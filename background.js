// MindShield Background Service Worker v3.7
// Background scripts can call localhost freely — no CORS issues
// Content scripts send messages here, background calls the API

const API_URL = "http://localhost:8000/analyze";

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "analyze") {
    // Call the backend from background (no CORS restriction)
    fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request.payload)
    })
    .then(res => res.json())
    .then(data => sendResponse({ success: true, data }))
    .catch(err => sendResponse({ success: false, error: err.message }));

    return true; // keep message channel open for async response
  }
});