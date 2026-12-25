const express = require("express");
const app = express();
app.use(express.json({ limit: "100kb" }));

// Health check (Render service alive ද බලන්න)
app.get("/", (req, res) => {
  res.json({ status: "ok", service: "kathapotha-api" });
});

// Simple CORS for mobile/web testing
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

// Cache (Render restart වෙනකම් memory එකේ තියෙයි)
const cache = new Map();

// Simple IP rate limit (minute එකකට 6 requests)
const hits = new Map();
function rateLimit(req, res, next) {
  const ip = req.headers["x-forwarded-for"] || req.socket.remoteAddress || "anon";
  const now = Date.now();
  const win = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  if (win.length >= 6) {
    return res.status(429).json({ error: "Rate limit exceeded. Try again in a minute." });
  }
  win.push(now);
  hits.set(ip, win);
  next();
}

app.post("/api/chapter", rateLimit, async (req, res) => {
  try {
    const topic = String(req.body?.topic || "").trim().slice(0, 120);
    const chapter = Math.max(1, Math.min(50, Number(req.body?.chapter || 1)));
    if (!topic) return res.status(400).json({ error: "topic is required" });

    const key = `${topic.toLowerCase()}::ch${chapter}`;
    if (cache.has(key)) {
      return res.json({ text: cache.get(key), cached: true });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return res.status(500).json({ error: "GEMINI_API_KEY missing on server" });

    const prompt = `Write Chapter ${chapter} of a Sinhala novel titled or inspired by "${topic}". Use natural Sinhala literary prose, clear paragraphs, dialogue, and end with a short cliffhanger.`;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }]
      })
    });

    const data = await r.json();
    if (!r.ok) {
      return res.status(r.status).json({ error: data?.error?.message || "Gemini error" });
    }

    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    if (!text) return res.status(502).json({ error: "Empty AI response" });

    cache.set(key, text);
    res.json({ text, cached: false });
  } catch (err) {
    res.status(500).json({ error: err.message || "Server error" });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log("KathaPotha API running on", port));
