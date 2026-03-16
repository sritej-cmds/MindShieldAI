"""
MindShield Backend v3.9
- Cross-source verification via Google News RSS
- Category-aware source matching
- Removes sites that don't work well in India
- llama-3.3-70b full power
"""

import os, json, re, httpx
from contextlib import asynccontextmanager
from typing import Optional
from urllib.parse import quote_plus
import xml.etree.ElementTree as ET

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from dotenv import load_dotenv
from groq import Groq
import chromadb
from chromadb.utils import embedding_functions

load_dotenv()

groq_client = Groq(api_key=os.environ.get("GROQ_API_KEY", "").strip())
chroma_client = chromadb.PersistentClient(path="./chroma_db")
embedding_fn = embedding_functions.SentenceTransformerEmbeddingFunction(model_name="all-MiniLM-L6-v2")

# ── Trusted sources (India-accessible only) ───────────────
TRUSTED_SOURCES = [
    {"id":"bbc-1",       "name":"BBC News",    "search":"https://www.bbc.co.uk/search?q={q}",             "categories":["world","politics","war","international","general"]},
    {"id":"apnews-1",    "name":"AP News",     "search":"https://apnews.com/search?q={q}",                "categories":["world","politics","science","health","general"]},
    {"id":"thehindu-1",  "name":"The Hindu",   "search":"https://www.thehindu.com/search/?q={q}",         "categories":["india","politics","business","general"]},
    {"id":"ndtv-1",      "name":"NDTV",        "search":"https://www.ndtv.com/search?searchtext={q}",     "categories":["india","politics","business","general"]},
    {"id":"indiatoday-1","name":"India Today", "search":"https://www.indiatoday.in/search/{q}",           "categories":["india","politics","business","general"]},
    {"id":"scroll-1",    "name":"Scroll.in",   "search":"https://scroll.in/search?q={q}",                 "categories":["india","politics","general"]},
    {"id":"wire-1",      "name":"The Wire",    "search":"https://thewire.in/?s={q}",                      "categories":["india","politics","general"]},
    {"id":"factcheck-1", "name":"FactCheck",   "search":"https://www.factcheck.org/?s={q}",               "categories":["misinformation","politics","viral","fact-check"]},
    {"id":"snopes-1",    "name":"Snopes",      "search":"https://www.snopes.com/search/{q}/",             "categories":["misinformation","viral","satire","fact-check"]},
    {"id":"boomlive-1",  "name":"BOOM Live",   "search":"https://www.boomlive.in/?s={q}",                 "categories":["india","misinformation","viral","fact-check"]},
    {"id":"altnews-1",   "name":"Alt News",    "search":"https://www.altnews.in/?s={q}",                  "categories":["india","misinformation","viral","fact-check"]},
    {"id":"who-1",       "name":"WHO",         "search":"https://www.who.int/home/search?indexCatalogue=genericsearchindex1&searchQuery={q}", "categories":["health","medicine","pandemic"]},
    {"id":"nature-1",    "name":"Nature",      "search":"https://www.nature.com/search?q={q}",            "categories":["science","research","technology","health"]},
    {"id":"techcrunch-1","name":"TechCrunch",  "search":"https://techcrunch.com/search/{q}/",             "categories":["technology","startups","business"]},
]

# Sources checked during cross-verification via Google News RSS
VERIFY_SOURCES = [
    "BBC News", "AP News", "The Hindu", "NDTV",
    "India Today", "Scroll.in", "The Wire", "BOOM Live", "Alt News"
]

CATEGORY_KEYWORDS = {
    "india":          ["india","indian","modi","bjp","congress","delhi","mumbai","bengaluru","rupee","ipl","bollywood","karnataka","maharashtra","cm","mp","mla"],
    "politics":       ["election","government","parliament","minister","policy","vote","political","senate","president","prime minister","party","bjp","congress","democrat","republican"],
    "business":       ["company","corporate","stock","market","revenue","profit","ceo","startup","investment","economy","gdp","trade","business","finance","property","real estate"],
    "technology":     ["ai","tech","software","app","cyber","digital","internet","data","robot","algorithm","startup","silicon","iphone","android","google","meta"],
    "health":         ["health","disease","virus","vaccine","hospital","doctor","medicine","cancer","covid","pandemic","drug","treatment","medical","who"],
    "science":        ["science","research","study","climate","space","nasa","environment","species","experiment","discovery","planet"],
    "misinformation": ["fake","false","viral","misleading","hoax","rumor","fact check","satire","fabricated","claim","debunk"],
    "war":            ["war","attack","military","bomb","strike","soldier","troops","conflict","missile","invasion","nato","israel","iran","ukraine","russia","hamas","hezbollah"],
    "world":          ["international","global","united nations","un","world","foreign","treaty","sanctions","diplomacy"],
    "finance":        ["stock","market","share","sensex","nifty","mutual fund","bank","rbi","fed","interest rate","inflation","crypto","bitcoin"],
}

def detect_categories(text: str, title: str) -> list:
    combined = (title + " " + text[:1000]).lower()
    matched = [cat for cat, kws in CATEGORY_KEYWORDS.items() if any(kw in combined for kw in kws)]
    return matched if matched else ["general"]

def get_relevant_sources(categories: list, keywords: str, n: int = 4) -> list:
    scored = sorted(
        [(len(set(categories) & set(s["categories"])), s) for s in TRUSTED_SOURCES],
        key=lambda x: x[0], reverse=True
    )
    encoded = quote_plus(keywords)
    results = []
    for _, source in scored[:n]:
        results.append({"name": source["name"], "url": source["search"].replace("{q}", encoded)})
    if len(results) < n:
        for s in TRUSTED_SOURCES:
            if "general" in s["categories"] and not any(r["name"] == s["name"] for r in results):
                results.append({"name": s["name"], "url": s["search"].replace("{q}", quote_plus(keywords))})
            if len(results) >= n: break
    return results

# ── Cross-source verification via Google News RSS ─────────
async def cross_verify(keywords: str) -> dict:
    """
    Search Google News RSS for the keywords.
    Check which trusted outlets appear in the results.
    Returns verification result with confidence level.
    """
    try:
        rss_url = f"https://news.google.com/rss/search?q={quote_plus(keywords)}&hl=en-IN&gl=IN&ceid=IN:en"
        async with httpx.AsyncClient(timeout=6.0, follow_redirects=True) as client:
            resp = await client.get(rss_url, headers={"User-Agent": "Mozilla/5.0"})
        
        if resp.status_code != 200:
            return {"verified_by": [], "confidence": "Unknown", "total_results": 0}

        root = ET.fromstring(resp.text)
        items = root.findall(".//item")

        found_sources = []
        seen = set()

        for item in items[:20]:  # check top 20 results
            source_el = item.find("source")
            source_name = source_el.text.strip() if source_el is not None else ""
            title_el = item.find("title")
            title_text = title_el.text.strip() if title_el is not None else ""
            link_el = item.find("link")
            link = link_el.text.strip() if link_el is not None else ""

            # Check if this result is from a trusted source
            for trusted in VERIFY_SOURCES:
                if trusted.lower() in source_name.lower() and trusted not in seen:
                    found_sources.append({
                        "name": trusted,
                        "headline": title_text[:100],
                        "url": link
                    })
                    seen.add(trusted)

        # Determine confidence
        count = len(found_sources)
        if count >= 3:
            confidence = "High"
        elif count == 2:
            confidence = "Medium"
        elif count == 1:
            confidence = "Low"
        else:
            confidence = "Unverified"

        return {
            "verified_by": found_sources,
            "confidence": confidence,
            "total_results": len(items)
        }

    except Exception as e:
        print(f"Cross-verify error: {e}")
        return {"verified_by": [], "confidence": "Unknown", "total_results": 0}

collection = None

@asynccontextmanager
async def lifespan(app: FastAPI):
    global collection
    collection = chroma_client.get_or_create_collection(name="mindshield_v5", embedding_function=embedding_fn)
    print("MindShield v4.0 ready.")
    yield

app = FastAPI(title="MindShield API v4.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.middleware("http")
async def add_private_network_header(request: Request, call_next):
    if request.method == "OPTIONS":
        response = JSONResponse(content={})
        response.headers["Access-Control-Allow-Origin"] = "*"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        response.headers["Access-Control-Allow-Headers"] = "*"
        response.headers["Access-Control-Allow-Private-Network"] = "true"
        return response
    response = await call_next(request)
    response.headers["Access-Control-Allow-Private-Network"] = "true"
    return response

# ── Models ────────────────────────────────────────────────
class ArticleRequest(BaseModel):
    text: str
    title: Optional[str] = ""
    url: Optional[str] = ""

class SourceSuggestion(BaseModel):
    name: str
    url: str

class VerifiedSource(BaseModel):
    name: str
    headline: str
    url: str

class VerificationResult(BaseModel):
    verified_by: list[VerifiedSource]
    confidence: str   # High | Medium | Low | Unverified | Unknown
    total_results: int

class AnalysisResponse(BaseModel):
    credibility_score: float
    negativity_score: float   # 0-100
    stress_score: float       # 0-10
    bias: str
    tone: str
    explanation: str
    topic_keywords: str
    sources: list[SourceSuggestion]
    verification: VerificationResult

class SourcesResponse(BaseModel):
    sources: list[SourceSuggestion]

# ── LLM helpers ───────────────────────────────────────────
def extract_keywords(title: str, text: str) -> str:
    try:
        response = groq_client.chat.completions.create(
            model="llama-3.3-70b-versatile",
            messages=[
                {"role":"system","content":"Extract 4-5 search keywords for this article's main topic. Return ONLY the keywords space-separated, one line, no punctuation, no explanation."},
                {"role":"user","content":f"Title: {title}\nText: {text[:400]}"}
            ],
            temperature=0.1, max_tokens=30
        )
        return re.sub(r'["\'\n]', ' ', response.choices[0].message.content.strip()).strip()
    except:
        return (title or "news")[:60]

def analyze_with_llm(text: str, title: str, verification: dict) -> dict:
    # Build verification context for LLM
    if verification["verified_by"]:
        sources_found = ", ".join([s["name"] for s in verification["verified_by"]])
        verify_context = f"Cross-verification: Story confirmed by {sources_found} (Confidence: {verification['confidence']})"
    else:
        verify_context = f"Cross-verification: Story NOT found on any major trusted outlet (Confidence: {verification['confidence']}). This is a strong red flag."

    system_prompt = """You are MindShield, a strict AI fact-checker and mental health impact analyzer. Be conservative — when in doubt score LOWER.

Return ONLY valid JSON, no markdown:
{
  "credibility_score": <number 0-10>,
  "negativity_score": <number 0-100, where 0=neutral/uplifting and 100=extreme fear-mongering/distressing>,
  "stress_score": <number 0-10, how much mental stress/anxiety this article causes a reader>,
  "bias": "<ONE of: Favors Government | Favors Opposition | Pro-Establishment | Anti-Establishment | Corporate-Friendly | People-Focused | Nationalist | Globalist | Sensationalist | Balanced | Unknown>",
  "tone": "<ONE of: Neutral | Informative | Sensational | Emotional | Satirical | Propaganda | Opinion | Promotional>",
  "explanation": "<2-3 plain English sentences explaining credibility AND emotional impact>"
}

CREDIBILITY scoring:
- 9-10: Multiple named sources, confirmed by trusted outlets, zero emotional language
- 7-8: Mostly factual, sources cited, confirmed by at least one trusted outlet
- 5-6: Some unverified claims, noticeable bias, or emotional framing
- 3-4: Misleading framing, big bias, OR not found on any trusted outlet
- 1-2: Clear misinformation or heavy propaganda
- 0: Dangerous false information

NEGATIVITY scoring (0-100):
- 0-20: Neutral, informative, positive or balanced
- 21-40: Mildly negative but factual
- 41-60: Noticeably negative, some fear language
- 61-80: Highly negative, fear-mongering, anxiety-inducing
- 81-100: Extreme distress, trauma-inducing language

STRESS scoring (0-10): How much mental stress this article causes. War/disaster/health scare = high stress. Balanced reporting = low.

Cross-verification: confirmed by 3+ outlets → credibility +1 | NOT found anywhere → credibility -2
Other credibility penalties (-1 each): no sources, clickbait headline, emotional language, anonymous author
Hard caps: RT/Breitbart/InfoWars → max credibility 3 | Satire → max 2 | Promotional → max 5"""

    response = groq_client.chat.completions.create(
        model="llama-3.3-70b-versatile",
        messages=[
            {"role":"system","content":system_prompt},
            {"role":"user","content":f"Title: {title}\n\nArticle:\n{text[:3000]}\n\n{verify_context}\n\nReturn JSON only."}
        ],
        temperature=0.1,
        max_tokens=400
    )
    raw = response.choices[0].message.content.strip()
    raw = re.sub(r"^```json\s*","",raw)
    raw = re.sub(r"\s*```$","",raw)
    return json.loads(raw)

# ── Endpoints ─────────────────────────────────────────────
@app.post("/analyze", response_model=AnalysisResponse)
async def analyze_article(req: ArticleRequest):
    if not req.text or len(req.text.strip()) < 50:
        raise HTTPException(status_code=400, detail="Article text too short.")

    keywords = extract_keywords(req.title or "", req.text)
    print(f"Keywords: {keywords}")

    categories = detect_categories(req.text, req.title or "")
    print(f"Categories: {categories}")

    # Run cross-verification and LLM analysis
    verification = await cross_verify(keywords)
    print(f"Verified by: {[s['name'] for s in verification['verified_by']]} | Confidence: {verification['confidence']}")

    try:
        result = analyze_with_llm(req.text, req.title or "", verification)
    except json.JSONDecodeError as e:
        import traceback; traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"LLM returned invalid JSON: {e}")
    except Exception as e:
        import traceback; traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"LLM error: {str(e)}")

    sources_raw = get_relevant_sources(categories, keywords)

    return AnalysisResponse(
        credibility_score=float(result.get("credibility_score", 5)),
        negativity_score=float(result.get("negativity_score", 50)),
        stress_score=float(result.get("stress_score", 5)),
        bias=result.get("bias","Unknown"),
        tone=result.get("tone","Unknown"),
        explanation=result.get("explanation","No explanation."),
        topic_keywords=keywords,
        sources=[SourceSuggestion(name=s["name"], url=s["url"]) for s in sources_raw],
        verification=VerificationResult(
            verified_by=[VerifiedSource(**s) for s in verification["verified_by"]],
            confidence=verification["confidence"],
            total_results=verification["total_results"]
        )
    )

@app.post("/sources", response_model=SourcesResponse)
async def fetch_sources(req: ArticleRequest):
    keywords = extract_keywords(req.title or "", req.text)
    categories = detect_categories(req.text, req.title or "")
    sources_raw = get_relevant_sources(categories, keywords, n=5)
    return SourcesResponse(
        sources=[SourceSuggestion(name=s["name"], url=s["url"]) for s in sources_raw]
    )

@app.get("/health")
def health():
    return {"status": "ok", "version": "4.0"}