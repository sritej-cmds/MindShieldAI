# MindShield — AI Fake News & Negativity Detector

Automatically scans news articles, detects misinformation, measures negativity, and protects your mental health.

---

## What It Does

MindShield is a browser extension that runs silently in the background. When you open any news article:

- Shows a floating badge with Negativity % and Credibility score
- Blocks the page if negativity exceeds 60% or credibility falls below 40%
- Shows a full analysis with explanation, tone, and stress score
- Cross-verifies the story against trusted outlets via Google News
- Suggests trusted alternative sources covering the same topic

---

## Features

| Feature | Description |
|---------|-------------|
| Auto-scan | Scans every news article automatically on page load |
| Negativity Score | 0–100% — how fear-inducing or distressing the article is |
| Stress Score | 0–10 — mental stress this article could cause the reader |
| Credibility Score | 0–10 — how factual and well-sourced the article is |
| Block Screen | Full-page warning for high negativity or low credibility |
| Cross-Verification | Checks if the story is reported by BBC, NDTV, The Hindu etc. |
| Trusted Sources | Links to the same story on verified Indian and international outlets |
| Tone Detection | Neutral, Sensational, Emotional, Propaganda, Opinion etc. |
| Smart Caching | Same article won't be scanned twice within 10 minutes |
| Smart Detection | Only scans news articles — ignores YouTube, Gmail, social media |

---

## How Blocking Works

| Condition | Action |
|-----------|--------|
| Negativity above 60% | Full block screen — "High Negativity Warning" |
| Credibility below 40% | Full block screen — "MindShield Warning" |
| Negativity between 36–60% | Orange badge — stays visible |
| Everything normal | Green badge — auto-hides after 8 seconds |

---

## Architecture

```
You open a news article
        |
content.js checks if this is a news article (scores HTML signals)
        |
background.js fetches Google News RSS (cross-verification)
background.js calls backend /analyze
        |
main.py (FastAPI + Groq Llama-3.3-70b)
  - LLM call 1: extract keywords
  - LLM call 2: analyze credibility, negativity, stress
  - category matching: pick relevant trusted sources
        |
Result returned to content.js
  - Show floating badge on page
  - Block if score crosses threshold
  - Cache result for 10 minutes
```

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Browser Extension | Chrome/Edge Manifest V3, Vanilla JS |
| Background Script | Service Worker — proxies API calls, runs cross-verification |
| Content Script | Injected into pages — detects articles, shows badge and block screen |
| Backend | FastAPI (Python) |
| AI Model | Groq — Llama-3.3-70b-versatile |
| Vector DB | ChromaDB + sentence-transformers |
| Cross-Verification | Google News RSS (parsed in browser) |

---

## Project Structure

```
fileneg/
├── manifest.json        # Extension config
├── background.js        # Service worker — API proxy and cross-verification
├── content.js           # Page script — article detection, badge, block screen
├── popup.html           # Extension popup UI
├── popup.js             # Popup logic
├── style.css            # Dark UI styling
└── backend/
    ├── main.py          # FastAPI server
    ├── requirements.txt # Python dependencies
    └── .env             # GROQ_API_KEY (never commit this)
```

---

## Local Setup

### Backend

```bash
cd backend
pip3 install -r requirements.txt
```

Get a free Groq API key at https://console.groq.com — go to API Keys and create one.

```bash
echo "GROQ_API_KEY=gsk_your_key_here" > .env
GROQ_API_KEY=gsk_your_key_here uvicorn main:app --reload --port 8000
```

Test the server is running:
```bash
curl http://localhost:8000/health
```

### Extension

1. Open Edge and go to edge://extensions
2. Enable Developer Mode
3. Click Load unpacked and select the fileneg/ folder
4. MindShield appears in the toolbar

---

## Public Deployment (Render.com)

1. Push this repo to GitHub, excluding the .env file
2. Go to render.com, create a New Web Service, and connect the repo
3. Set the following:
   - Build command: `pip install -r requirements.txt`
   - Start command: `uvicorn main:app --host 0.0.0.0 --port 8000`
   - Environment variable: `GROQ_API_KEY = gsk_your_key`
4. After deployment, update one line in background.js:
```js
const API_URL = "https://your-app.onrender.com/analyze";
```
5. Anyone can now install the extension without running a local server

---

## Score Guide

### Negativity Score (0–100%)

| Score | Meaning |
|-------|---------|
| 0–20% | Neutral or positive |
| 21–35% | Mildly negative but factual |
| 36–60% | Noticeably negative — stay aware |
| 61–80% | Highly negative — blocked |
| 81–100% | Extreme distress content — blocked |

### Credibility Score (0–10)

| Score | Meaning |
|-------|---------|
| 8–10 | Credible — well-sourced and factual |
| 5–7 | Questionable — some bias or unverified claims |
| 3–4 | Misleading — significant bias or missing context |
| 0–2 | Dangerous — misinformation or propaganda |

### Stress Score (0–10)

Measures the mental stress or anxiety this article could cause. War, crime, and health scares score high. Entertainment and sports score low.

---

## Demo Script

1. Open reddit.com/r/news and click a war or crisis article.
   The block screen appears: "MindShield Warning — 10% Credibility"

2. Open republicworld.com and click a crime article.
   Block screen: "High Negativity Warning — 80%"

3. Open ndtv.com and click a Bollywood article.
   Green badge: "0% Low Negativity — Cred: 70%"

4. Click the extension icon on any article.
   Shows the Negativity ring, Credibility tag, and Stress score.
   Shows cross-verification: "Verified by The Hindu, NDTV"
   Shows trusted source links for the same topic.

---

## Important Notes

- The backend must be running (locally or on Render) for the extension to work
- Free Groq tier limit is 100,000 tokens per day — create a fresh account for demo day
- Never commit the .env file — it contains your API key
- Results are cached for 10 minutes per URL to save tokens
- The extension only scans article pages — it skips homepages, search pages, and social media

---

## Team

Built for a hackathon to address the problem of fake news and negative media content harming people's mental health.

Stack: FastAPI, Groq Llama-3.3-70b, ChromaDB, Chrome/Edge MV3, Google News RSS
