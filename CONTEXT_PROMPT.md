# MindShield — Full Project Context Prompt

Use this prompt to bring any AI assistant (or teammate) fully up to speed on the project instantly.

---

## PROMPT TO COPY:

We are building **MindShield**, an AI-powered fake news detection system built for a hackathon. Here is everything you need to know:

---

### What It Does
MindShield is a browser extension (Chrome/Edge) + FastAPI backend that:
1. **Automatically scans** any news article a user opens
2. Shows a **floating badge** in the bottom-right corner of the page with a credibility % score
3. If the article scores **below 40% credibility**, it shows a **full-page block screen** warning the user, with two options: "Go back to safety" or "I understand the risk — proceed anyway"
4. Shows **bias in plain English** (e.g. "Corporate-Friendly", "Favors Government") instead of confusing Left/Right labels
5. Suggests **trusted alternative sources** that cover the same topic (e.g. if you're reading about an Iran war article, it links to Reuters/BBC/AP News search results for that exact topic)
6. All results are shown in a **popup UI** when you click the extension icon, with an animated credibility ring, verdict badge, analysis explanation, and source links

---

### Tech Stack
| Layer | Technology |
|-------|-----------|
| Browser Extension | Chrome/Edge Manifest V3, Vanilla JS |
| Background script | `background.js` — watches tab URLs, triggers auto-scan on article pages |
| Content script | `content.js` — injected into every page, extracts text, shows badge + block screen |
| Popup UI | `popup.html` + `popup.js` + `style.css` — dark editorial design |
| Backend | FastAPI (Python), running on `localhost:8000` |
| AI Model | Groq API — `llama-3.3-70b-versatile` |
| Vector DB | ChromaDB + sentence-transformers (`all-MiniLM-L6-v2`) for RAG |
| RAG | Retrieves relevant trusted sources based on article topic |

---

### File Structure
```
files1/
├── manifest.json        # Extension config (MV3, permissions: activeTab, scripting, storage, tabs)
├── background.js        # Service worker — detects article URLs, triggers autoScan message
├── content.js           # Injected script — extracts text, calls backend, shows badge/block screen
├── popup.html           # Extension popup HTML
├── popup.js             # Popup logic — manual scan, cache check, renders results
├── style.css            # Dark UI (Syne + DM Sans fonts, mint green accent #4fffb0)
└── backend/
    ├── main.py          # FastAPI app with /analyze and /health endpoints
    ├── requirements.txt # fastapi, uvicorn, groq, chromadb, sentence-transformers, python-dotenv
    └── .env             # GROQ_API_KEY=gsk_...
```

---

### How Auto-Scan Works
1. `background.js` listens to `chrome.tabs.onUpdated`
2. When a tab finishes loading, it checks if the URL looks like an article (long slug, contains /news/, /article/, date pattern, etc.) and is not a skipped domain (Google, YouTube, Twitter, etc.)
3. If it passes, it sends an `autoScan` message to `content.js`
4. `content.js` extracts article text, sends it to the FastAPI backend
5. Backend returns: `credibility_score`, `bias`, `tone`, `explanation`, `topic_keywords`, `sources`
6. `content.js` injects a floating badge on the page
7. If score < 4 (below 40%), it also injects a full-page block screen
8. Results are cached in `chrome.storage.local` for 10 minutes per URL

---

### API Endpoint
**POST** `http://localhost:8000/analyze`

Request body:
```json
{
  "text": "article text here (max 4000 chars)",
  "title": "Article title",
  "url": "https://source-url.com/article"
}
```

Response:
```json
{
  "credibility_score": 7.5,
  "bias": "Corporate-Friendly",
  "tone": "Informative",
  "explanation": "The article is mostly factual but lacks named sources and uses promotional language in places.",
  "topic_keywords": "Godrej Properties quiet luxury real estate",
  "sources": [
    { "name": "Reuters", "url": "https://www.reuters.com/search/news?blob=Godrej+Properties+quiet+luxury" },
    { "name": "The Hindu", "url": "https://www.thehindu.com/search/?q=Godrej+Properties+quiet+luxury" }
  ]
}
```

---

### Credibility Score Guide
| Score | Meaning |
|-------|---------|
| 8–10 | ✅ Credible |
| 5–7 | ⚠️ Questionable |
| 3–4 | ❌ Misleading |
| 0–2 | 🚫 Dangerous misinformation |

**Block screen triggers at score < 4 (below 40%)**

---

### Bias Labels (Plain English)
Favors Government, Favors Opposition, Pro-Establishment, Anti-Establishment, Corporate-Friendly, People-Focused, Nationalist, Globalist, Sensationalist, Balanced, Unknown

---

### Smart Source Matching
The backend detects the article's **category** (india, politics, business, health, science, war, misinformation, etc.) using keyword matching, then picks trusted sources from a list that cover that category. For example:
- Business article → Reuters, Bloomberg, The Hindu
- Health article → WHO, AP News, Nature
- Indian politics → The Hindu, NDTV, Alt News
- Fake/viral content → Snopes, FactCheck, BOOM Live

Source links are **topic-specific search URLs** — clicking "Reuters" opens Reuters search for the article's extracted keywords, not just the Reuters homepage.

---

### LLM Prompt Strategy
The system makes **2 LLM calls per scan**:
1. **Keyword extraction** — extracts 4-5 search keywords from the title + first 400 chars
2. **Full analysis** — sends article text (first 3500 chars) + trusted source context, gets back JSON with score/bias/tone/explanation

The analysis prompt is strict with penalties:
- No sources cited → -1
- Clickbait headline → -1
- Emotional/fear language → -1
- Anonymous author → -1
- Known bad outlets (RT, Breitbart, InfoWars) → max score 3
- Satire sites → max score 2

---

### Known Constraints
- Groq free tier: **100,000 tokens/day** — use a fresh account for demo day
- Backend must be running locally (not deployed) — run with: `GROQ_API_KEY=gsk_... uvicorn main:app --reload --port 8000`
- Extension only auto-scans pages that look like articles — homepages and social media are skipped
- Cache TTL is 10 minutes per URL

---

### Planned Features (Not Yet Built)
- Website frontend (upload image/URL/text → same analysis)
- OCR for image/screenshot analysis
- WhatsApp forward checker
- Claim-by-claim fact extraction
- Headline vs body mismatch detector
- Personal scan history dashboard
- Hindi/regional language support

---

Now you are fully up to speed. You can help with: adding new features, fixing bugs, improving the UI, writing the backend, building the website frontend, or anything else related to MindShield.
