const API_URL = "http://localhost:8000/analyze";

function showOnly(id) {
  ["idle-state","loading-state","result-state","error-state"].forEach(s => {
    document.getElementById(s).classList.toggle("hidden", s !== id);
  });
}

function animateScore(negativity) {
  const arc = document.getElementById("score-arc");
  const numEl = document.getElementById("score-number");
  const ring = arc.closest("svg");
  const circumference = 150.8;
  // Higher negativity = more filled ring, red color
  const offset = circumference * (1 - Math.max(0, Math.min(100, negativity)) / 100);
  ring.className.baseVal = "score-ring " + (negativity > 60 ? "low" : negativity > 35 ? "medium" : "high");
  arc.style.transition = "stroke-dashoffset 0.8s cubic-bezier(0.34,1.56,0.64,1)";
  arc.style.strokeDashoffset = offset;
  let current = 0;
  const step = negativity / 30;
  const timer = setInterval(() => {
    current = Math.min(current + step, negativity);
    numEl.textContent = Math.round(current);
    if (current >= negativity) clearInterval(timer);
  }, 25);
}

function setVerdict(negativity) {
  const badge = document.getElementById("verdict-badge");
  if (negativity <= 35)      { badge.textContent = "✓ Low Negativity";  badge.className = "verdict-badge credible"; }
  else if (negativity <= 60) { badge.textContent = "⚠ Moderate";        badge.className = "verdict-badge questionable"; }
  else                       { badge.textContent = "✗ High Negativity"; badge.className = "verdict-badge misleading"; }
}

function renderSources(sources, keywords) {
  const list    = document.getElementById("sources-list");
  const section = document.getElementById("sources-section");
  const label   = document.getElementById("sources-label");
  list.innerHTML = "";

  if (!sources || sources.length === 0) {
    section.classList.add("hidden");
    return;
  }
  section.classList.remove("hidden");

  if (keywords) {
    label.innerHTML = `
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"/>
        <path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"/>
      </svg>
      Same story on trusted sites
    `;
  }

  sources.forEach(src => {
    const li = document.createElement("li");
    const a  = document.createElement("a");
    a.href = src.url;
    a.textContent = src.name;
    a.addEventListener("click", e => {
      e.preventDefault();
      chrome.tabs.create({ url: src.url });
    });
    li.appendChild(a);
    list.appendChild(li);
  });
}


// ── Render verification ──────────────────────────────────
function renderVerification(v) {
  const section    = document.getElementById("verify-section");
  const confidence = document.getElementById("verify-confidence");
  const verdict    = document.getElementById("verify-verdict");
  const list       = document.getElementById("verify-list");

  if (!section || !confidence || !verdict || !list) return; // elements not in DOM yet
  if (!v) { section.classList.add("hidden"); return; }
  section.classList.remove("hidden");

  const level = (v.confidence || "unknown").toLowerCase();
  const colorMap = { high: "var(--accent)", medium: "var(--warn)", low: "var(--warn)", unverified: "var(--danger)", unknown: "var(--muted)" };
  const color = colorMap[level] || "var(--muted)";

  confidence.style.color = color;
  confidence.textContent = "Confidence: " + (v.confidence || "Unknown");

  if (v.verified_by && v.verified_by.length > 0) {
    verdict.textContent = "Story reported by " + v.verified_by.length + " trusted outlet" + (v.verified_by.length > 1 ? "s" : "");
    verdict.style.color = "var(--accent)";
  } else {
    verdict.textContent = "No major outlets reporting this story — possible misinformation";
    verdict.style.color = "var(--danger)";
  }

  list.innerHTML = "";
  if (v.verified_by && v.verified_by.length > 0) {
    v.verified_by.forEach(item => {
      const row = document.createElement("div");
      row.className = "verify-item";
      row.innerHTML = '<span class="verify-dot reported"></span>';
      const a = document.createElement("a");
      a.textContent = item.name;
      a.title = item.headline || "";
      if (item.url) {
        a.addEventListener("click", e => { e.preventDefault(); chrome.tabs.create({ url: item.url }); });
        a.style.cursor = "pointer";
      }
      const tag = document.createElement("span");
      tag.className = "verify-status-text reported";
      tag.textContent = "✓ reported";
      row.appendChild(a);
      row.appendChild(tag);
      list.appendChild(row);
    });
  }
}

function renderResult(data) {
  // Show result state FIRST so all elements are visible/accessible
  showOnly("result-state");

  const negativity = data.negativity_score || 0;
  const credibility = data.credibility_score || 0;
  const stress = data.stress_score || 0;

  animateScore(negativity);
  setVerdict(negativity);
  document.getElementById("tone-tag").textContent = "Tone: " + (data.tone || "Unknown");
  document.getElementById("explanation").textContent = data.explanation || "No explanation provided.";
  renderSources(data.sources || [], data.topic_keywords || "");
  renderVerification(data.verification || null);

  // Credibility as small tag
  const credColor  = credibility >= 7 ? "var(--accent)" : credibility >= 4 ? "var(--warn)" : "var(--danger)";
  const stressColor= stress >= 7 ? "var(--danger)" : stress >= 4 ? "var(--warn)" : "var(--accent)";
  document.getElementById("credibility-tag").innerHTML =
    `Credibility: <span style="color:${credColor};font-weight:600;">${credibility.toFixed(1)} / 10</span>`;
  document.getElementById("stress-tag").innerHTML =
    `Stress: <span style="color:${stressColor};font-weight:600;">${stress.toFixed(1)} / 10</span>`;

  const highNeg  = negativity > 60;
  const lowCred  = credibility < 4;

  // Block banner based on negativity primarily
  document.getElementById("negativity-banner").classList.toggle("hidden", !highNeg);
  document.getElementById("warning-banner").classList.toggle("hidden", !lowCred || highNeg);
  document.getElementById("unblock-btn").classList.toggle("hidden", !highNeg && !lowCred);
}

async function scanArticle() {
  showOnly("loading-state");
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    // Use cache if fresh (< 10 mins)
    const cacheKey = `scan_${tab.url}`;
    const cached = await chrome.storage.local.get(cacheKey);
    if (cached[cacheKey] && (Date.now() - cached[cacheKey].scannedAt < 10 * 60 * 1000)) {
      document.getElementById("auto-badge").classList.remove("hidden");
      renderResult(cached[cacheKey]);
      return;
    }

    const response = await new Promise((resolve, reject) => {
      chrome.tabs.sendMessage(tab.id, { action: "getText" }, res => {
        if (chrome.runtime.lastError) reject(new Error("Could not read page. Try refreshing first."));
        else resolve(res);
      });
    });

    if (!response?.text) throw new Error("Could not extract article text from this page.");

    // Route through background.js to avoid CORS on localhost
    const data = await new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({
        action: "analyze",
        payload: { text: response.text.substring(0, 4000), title: response.title, url: response.url }
      }, res => {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else if (!res?.success) reject(new Error(res?.error || "Backend error"));
        else resolve(res.data);
      });
    });
    chrome.storage.local.set({ [cacheKey]: { ...data, scannedAt: Date.now(), url: tab.url } });

    if (data.credibility_score < 4) {
      chrome.tabs.sendMessage(tab.id, {
        action: "injectBlock",
        reason: "credibility",
        score: data.credibility_score * 10,
        explanation: data.explanation,
        keywords: data.topic_keywords,
        sources: data.sources
      });
    } else if ((data.negativity_score || 0) > 60) {
      chrome.tabs.sendMessage(tab.id, {
        action: "injectBlock",
        reason: "negativity",
        score: data.negativity_score,
        explanation: data.explanation,
        keywords: data.topic_keywords,
        sources: data.sources
      });
    }

    renderResult(data);

  } catch (err) {
    document.getElementById("error-msg").textContent = err.message || "Something went wrong.";
    showOnly("error-state");
  }
}

async function dismissBlock() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  chrome.tabs.sendMessage(tab.id, { action: "removeBlock" });
  document.getElementById("unblock-btn").classList.add("hidden");
  document.getElementById("warning-banner").classList.add("hidden");
  document.getElementById("negativity-banner").classList.add("hidden");
}

async function checkExistingScan() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) return;

  const normalize = url => url.replace(/\/$/, "").split("#")[0]; // strip trailing slash + hash
  const tabUrl = normalize(tab.url);

  // Scan all storage keys
  const all = await chrome.storage.local.get(null);
  for (const [key, value] of Object.entries(all)) {
    if (!key.startsWith("scan_") || !value?.scannedAt) continue;
    if (Date.now() - value.scannedAt > 10 * 60 * 1000) continue; // expired
    const cachedUrl = normalize(key.slice(5));
    if (cachedUrl === tabUrl) {
      document.getElementById("auto-badge").classList.remove("hidden");
      renderResult(value);
      return;
    }
  }
}

document.addEventListener("DOMContentLoaded", () => {
  checkExistingScan();
  document.getElementById("scan-btn").addEventListener("click", scanArticle);
  document.getElementById("rescan-btn").addEventListener("click", () => {
    chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
      chrome.storage.local.remove(`scan_${tab.url}`, () => {
        showOnly("idle-state");
      });
    });
  });
  document.getElementById("retry-btn").addEventListener("click", scanArticle);
  document.getElementById("unblock-btn").addEventListener("click", dismissBlock);
});

chrome.runtime.onMessage.addListener((request) => {
  if (request.action === "scanComplete") {
    document.getElementById("auto-badge").classList.remove("hidden");
    renderResult(request.data);
  }
});