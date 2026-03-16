// MindShield Content Script v3.7
// API calls routed through background.js to avoid CORS on localhost

// ── Smart article detector ────────────────────────────────
function isNewsArticle() {
  const url  = window.location.href;
  const path = window.location.pathname;
  if (url.startsWith("chrome://") || url.startsWith("edge://") || url.startsWith("about:")) return false;
  const segments = path.split("/").filter(Boolean);
  if (segments.length === 0) return false;

  // Skip search result pages immediately
  const searchParams = new URLSearchParams(window.location.search);
  if (searchParams.has("q") || searchParams.has("s") || searchParams.has("search") ||
      searchParams.has("query") || searchParams.has("searchtext") ||
      /\/(search|find|results)\/?(\?|$)/i.test(path)) {
    return false;
  }

  let score = 0;

  const ogType     = document.querySelector('meta[property="og:type"]')?.content || "";
  const articleTag = document.querySelector("article");
  const schemaType = document.querySelector('[itemtype*="NewsArticle"],[itemtype*="Article"],[itemtype*="BlogPosting"]');

  if (ogType.toLowerCase().includes("article")) score += 3;
  if (articleTag) score += 2;
  if (schemaType) score += 3;

  const h1 = document.querySelector("article h1,[role='main'] h1,h1");
  const h1Text = h1?.innerText?.trim() || "";
  if (h1Text.length > 20 && h1Text.length < 300) score += 2;

  const hasAuthor = !!document.querySelector('[class*="author"],[class*="byline"],[rel="author"],[itemprop="author"]');
  if (hasAuthor) score += 2;

  const hasDate = !!(
    document.querySelector('time[datetime]') ||
    document.querySelector('[itemprop="datePublished"]') ||
    document.querySelector('[class*="publish"],[class*="date"]')
  );
  if (hasDate) score += 2;

  const bodyLen = document.body?.innerText?.trim().length || 0;
  if (bodyLen > 500)  score += 1;
  if (bodyLen > 1500) score += 1;

  const articleURLPatterns = [
    /\/\d{4}\/\d{2}\/\d{2}\//, /\/article\//i, /\/news\//i, /\/story\//i,
    /\/opinion\//i, /\/report\//i, /\/blog\//i, /\/post\//i, /\/world\//i,
    /\/politics\//i, /articleshow\//i, /\/[a-z0-9][a-z0-9\-]{25,}\/?$/
  ];
  if (articleURLPatterns.some(p => p.test(url))) score += 1;

  const isVideo    = !!(document.querySelector('video[src],iframe[src*="youtube"]') && !articleTag);
  const isProfile  = /\/(profile|account|user|settings|dashboard|login|signup)\//i.test(path);
  const isProduct  = !!(document.querySelector('[itemtype*="Product"],[class*="add-to-cart"]'));

  if (isVideo)   score -= 3;
  if (isProfile) score -= 4;
  if (isProduct) score -= 4;

  console.log(`MindShield: article score = ${score} for ${url}`);
  return score >= 3;
}

// ── Extract article text ──────────────────────────────────
function extractArticleText() {
  const selectors = [
    "article", '[role="main"]', ".article-body", ".post-content",
    ".entry-content", ".story-body", "#article-body", "main",
    ".content", "#content", ".post", ".article"
  ];
  let articleText = "";
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el && el.innerText.trim().length > 150) { articleText = el.innerText.trim(); break; }
  }
  if (!articleText) articleText = document.body.innerText.trim();
  return { text: articleText, title: document.title || "", url: window.location.href };
}

// ── Call backend via background (avoids CORS) ─────────────
function callBackend(payload) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ action: "analyze", payload }, response => {
      if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
      if (!response?.success) return reject(new Error(response?.error || "Unknown error"));
      resolve(response.data);
    });
  });
}

// ── Floating badge ────────────────────────────────────────
function injectFloatingBadge(score, bias, tone, negativity = 0) {
  if (document.getElementById("mindshield-badge")) return;
  // Negativity is now the PRIMARY metric shown in badge
  const percent  = Math.round(negativity);
  const color    = negativity > 60 ? "#ff4d6d" : negativity > 35 ? "#ffb340" : "#4fffb0";
  const label    = negativity > 60 ? "High Negativity" : negativity > 35 ? "Moderate" : "Low Negativity";
  const icon     = negativity > 60 ? "✗" : negativity > 35 ? "⚠" : "✓";
  const bgColor  = negativity > 60 ? "rgba(255,77,109,0.1)" : negativity > 35 ? "rgba(255,179,64,0.1)" : "rgba(79,255,176,0.1)";
  const border   = negativity > 60 ? "rgba(255,77,109,0.3)" : negativity > 35 ? "rgba(255,179,64,0.3)" : "rgba(79,255,176,0.3)";
  const credColor= score >= 7 ? "#4fffb0" : score >= 4 ? "#ffb340" : "#ff4d6d";

  const badge = document.createElement("div");
  badge.id = "mindshield-badge";
  badge.style.cssText = `
    position:fixed;bottom:24px;right:24px;z-index:2147483646;
    background:#0d0f12;border:1px solid ${border};border-radius:14px;
    padding:10px 16px;display:flex;align-items:center;gap:10px;
    box-shadow:0 8px 32px rgba(0,0,0,0.5);
    animation:msSlideUp 0.4s cubic-bezier(0.34,1.56,0.64,1);
    font-family:'Segoe UI',Arial,sans-serif;min-width:180px;
    transition:transform 0.2s,box-shadow 0.2s;
  `;
  badge.innerHTML = `
    <style>
      @keyframes msSlideUp{from{opacity:0;transform:translateY(20px)}to{opacity:1;transform:translateY(0)}}
      #mindshield-badge:hover{transform:translateY(-2px);box-shadow:0 12px 40px rgba(0,0,0,0.6);}
      #ms-badge-close:hover{opacity:1!important;}
    </style>
    <div style="width:32px;height:32px;border-radius:8px;background:${bgColor};border:1px solid ${border};
      display:flex;align-items:center;justify-content:center;flex-shrink:0;font-size:14px;color:${color};">${icon}</div>
    <div style="flex:1;min-width:0;">
      <div style="display:flex;align-items:baseline;gap:5px;">
        <span style="font-size:20px;font-weight:800;color:${color};line-height:1;">${percent}%</span>
        <span style="font-size:11px;font-weight:600;color:${color};">${label}</span>
      </div>
      <div style="font-size:10px;color:#6b7280;margin-top:1px;">
        ${tone}
      </div>
      <div style="font-size:10px;margin-top:1px;">
        <span style="color:${credColor};">⬤</span> <span style="color:#6b7280;">Cred: ${Math.round(score * 10)}%</span>
      </div>
    </div>
    <button id="ms-badge-close"
      style="background:none;border:none;color:#4b5563;font-size:16px;cursor:pointer;padding:0;line-height:1;opacity:0.6;flex-shrink:0;">×</button>
  `;
  document.body.appendChild(badge);
  badge.querySelector("#ms-badge-close").addEventListener("click", e => { e.stopPropagation(); badge.remove(); });
  if (negativity <= 35) {
    setTimeout(() => {
      const b = document.getElementById("mindshield-badge");
      if (b) { b.style.transition="opacity 0.5s,transform 0.5s"; b.style.opacity="0"; b.style.transform="translateY(10px)"; setTimeout(()=>b.remove(),500); }
    }, 8000);
  }
}

// ── Block screen ──────────────────────────────────────────
function injectBlockScreen(reason, score, explanation, keywords, sources) {
  if (document.getElementById("mindshield-block")) return;
  const isNeg      = reason === "negativity";
  const percent    = Math.round(score);
  const blockTitle = isNeg ? "⚠ High Negativity Warning"    : "⚠ MindShield Warning";
  const blockSub   = isNeg ? "This article is highly negative and may harm your mental health"
                           : "This article has been flagged as potentially misleading";
  const scoreLabel = isNeg ? "Negativity Score"              : "Credibility Score";
  const threshold  = isNeg ? "Above safe threshold (60%)"    : "Below safe threshold (40%)";
  const sourcesHTML = sources && sources.length > 0
    ? `<div style="margin-top:20px;">
        <p style="color:#6b7280;font-size:13px;margin-bottom:10px;">Read verified coverage instead:</p>
        <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:center;">
          ${sources.map(s=>`<a href="${s.url}" target="_blank" rel="noopener"
            style="color:#4fffb0;font-size:12px;text-decoration:none;background:rgba(79,255,176,0.08);
            border:1px solid rgba(79,255,176,0.2);padding:5px 14px;border-radius:20px;">↗ ${s.name}</a>`).join("")}
        </div>
      </div>` : "";

  const overlay = document.createElement("div");
  overlay.id = "mindshield-block";
  overlay.style.cssText = `position:fixed;inset:0;z-index:2147483647;background:#0a0c0f;
    font-family:'Segoe UI',Arial,sans-serif;display:flex;flex-direction:column;
    align-items:center;justify-content:center;padding:24px;text-align:center;animation:msFadeIn 0.4s ease;`;
  overlay.innerHTML = `
    <style>
      @keyframes msFadeIn{from{opacity:0;transform:scale(0.97)}to{opacity:1;transform:scale(1)}}
      @keyframes msPulse{0%,100%{box-shadow:0 0 0 0 rgba(255,77,109,0.4)}50%{box-shadow:0 0 0 16px rgba(255,77,109,0)}}
      #mindshield-block *{box-sizing:border-box;}
      #ms-proceed:hover{background:rgba(255,255,255,0.08)!important;color:#e8eaf0!important;}
    </style>
    <div style="max-width:520px;width:100%;">
      <div style="width:72px;height:72px;border-radius:50%;background:rgba(255,77,109,0.1);
        border:2px solid rgba(255,77,109,0.4);display:flex;align-items:center;justify-content:center;
        margin:0 auto 20px;animation:msPulse 2s infinite;">
        <svg width="34" height="34" viewBox="0 0 24 24" fill="none">
          <path d="M12 2L3 7v5c0 5.25 3.75 10.15 9 11.35C17.25 22.15 21 17.25 21 12V7L12 2z"
            fill="rgba(255,77,109,0.2)" stroke="#ff4d6d" stroke-width="1.5"/>
          <path d="M12 8v4M12 16h.01" stroke="#ff4d6d" stroke-width="2" stroke-linecap="round"/>
        </svg>
      </div>
      <h1 style="color:#e8eaf0;font-size:22px;font-weight:700;margin:0 0 6px;">${blockTitle}</h1>
      <p style="color:#6b7280;font-size:13px;margin:0 0 24px;">${blockSub}</p>
      <div style="display:inline-flex;align-items:center;gap:12px;background:rgba(255,77,109,0.08);
        border:1px solid rgba(255,77,109,0.25);border-radius:12px;padding:14px 28px;margin-bottom:20px;">
        <span style="font-size:40px;font-weight:800;color:#ff4d6d;">${percent}%</span>
        <div style="text-align:left;">
          <div style="color:#ff4d6d;font-size:13px;font-weight:600;">${scoreLabel}</div>
          <div style="color:#6b7280;font-size:11px;">${threshold}</div>
        </div>
      </div>
      <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);
        border-radius:10px;padding:14px 18px;margin-bottom:4px;text-align:left;">
        <p style="color:#9ca3af;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.8px;margin:0 0 6px;">Why was this flagged?</p>
        <p style="color:#d1d5db;font-size:13px;line-height:1.65;margin:0;">${explanation}</p>
      </div>
      ${sourcesHTML}
      <div style="display:flex;gap:10px;margin-top:24px;justify-content:center;flex-wrap:wrap;">
        <button id="ms-proceed"
          style="background:transparent;border:1px solid rgba(255,255,255,0.12);color:#6b7280;
          font-size:13px;padding:10px 20px;border-radius:8px;cursor:pointer;transition:all 0.2s;">
          I understand the risk — proceed anyway
        </button>
        <button id="ms-back"
          style="background:linear-gradient(135deg,#1d3a2b,#0f2419);border:1px solid rgba(79,255,176,0.3);
          color:#4fffb0;font-size:13px;font-weight:600;padding:10px 20px;border-radius:8px;cursor:pointer;">
          ← Go back to safety
        </button>
      </div>
      <p style="color:#1f2937;font-size:11px;margin-top:20px;">🛡 Protected by MindShield v3.7</p>
    </div>`;
  document.body.appendChild(overlay);
  document.body.style.overflow = "hidden";
  overlay.querySelector("#ms-proceed").addEventListener("click", () => { overlay.remove(); document.body.style.overflow = ""; });
  overlay.querySelector("#ms-back").addEventListener("click", () => { history.back(); });
  new MutationObserver(mutations => {
    for (const m of mutations)
      for (const node of m.removedNodes)
        if (node.id === "mindshield-block") document.body.style.overflow = "";
  }).observe(document.body, { childList: true });
}

function removeBlockScreen() {
  const el = document.getElementById("mindshield-block");
  if (el) { el.remove(); document.body.style.overflow = ""; }
}

// ── Auto scan ─────────────────────────────────────────────
async function runAutoScan() {
  if (window.__mindshieldScanned) return;
  if (!isNewsArticle()) return;

  const { text, title, url } = extractArticleText();
  if (!text || text.length < 200) return;

  window.__mindshieldScanned = true;

  try {
    const cacheKey = `scan_${url}`;
    const cached = await new Promise(resolve => chrome.storage.local.get(cacheKey, resolve));
    const cachedResult = cached[cacheKey];

    if (cachedResult && (Date.now() - cachedResult.scannedAt < 10 * 60 * 1000)) {
      injectFloatingBadge(cachedResult.credibility_score, cachedResult.bias, cachedResult.tone, cachedResult.negativity_score || 0);
      if (cachedResult.credibility_score < 4) {
        injectBlockScreen("credibility", cachedResult.credibility_score * 10, cachedResult.explanation, cachedResult.topic_keywords, cachedResult.sources);
      } else if ((cachedResult.negativity_score || 0) > 60) {
        injectBlockScreen("negativity", cachedResult.negativity_score, cachedResult.explanation, cachedResult.topic_keywords, cachedResult.sources);
      }
      chrome.runtime.sendMessage({ action: "scanComplete", data: cachedResult, url }).catch(() => {});
      return;
    }

    // ✅ Call via background to avoid CORS on localhost
    const data = await callBackend({ text: text.substring(0, 4000), title, url });

    chrome.storage.local.set({ [cacheKey]: { ...data, scannedAt: Date.now(), url } });
    injectFloatingBadge(data.credibility_score, data.bias, data.tone, data.negativity_score || 0);
    if (data.credibility_score < 4) {
      injectBlockScreen("credibility", data.credibility_score * 10, data.explanation, data.topic_keywords, data.sources);
    } else if ((data.negativity_score || 0) > 60) {
      injectBlockScreen("negativity", data.negativity_score, data.explanation, data.topic_keywords, data.sources);
    }
    chrome.runtime.sendMessage({ action: "scanComplete", data, url }).catch(() => {});

  } catch (e) {
    console.warn("MindShield: scan failed —", e.message);
    window.__mindshieldScanned = false;
  }
}

// ── Message listener ──────────────────────────────────────
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "getText") { sendResponse(extractArticleText()); return true; }
  if (request.action === "autoScan") { window.__mindshieldScanned = false; runAutoScan(); sendResponse({ started: true }); return true; }
  if (request.action === "removeBlock") { removeBlockScreen(); sendResponse({ removed: true }); return true; }
  if (request.action === "injectBlock") { injectBlockScreen(request.reason || "credibility", request.score, request.explanation, request.keywords, request.sources); sendResponse({ injected: true }); return true; }
});

// ── Run on page load ──────────────────────────────────────
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", runAutoScan);
} else {
  runAutoScan();
}