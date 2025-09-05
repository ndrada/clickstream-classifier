require('dotenv').config();
const express = require("express");
const app = express();

app.use(express.json());
app.set('trust proxy', true);

const { pool } = require('./db');
const cors = require('cors');
app.use(cors());

//utils
function intervalsFrom(clicksMs){
  const ivals = [];
  for (let i = 1; i < clicksMs.length; i++) {
    ivals.push(clicksMs[i] - clicksMs[i - 1]);
  }
  return ivals;
}
function mean(nums){ return nums.length ? nums.reduce((a,b)=>a+b,0)/nums.length : 0; }
function stddev(nums){
  if (nums.length < 2) return 0;
  const m = mean(nums);
  return Math.sqrt(mean(nums.map(n => (n - m) ** 2)));
}

//classifier
function classify(event) {
  const clicksMs = (event.clicks || []).map(t => new Date(t).getTime());
  if (clicksMs.length < 2) return "human";

  const duration = clicksMs[clicksMs.length - 1] - clicksMs[0];
  const ivals = intervalsFrom(clicksMs);
  const avg = mean(ivals);
  const sd = stddev(ivals);
  const cv = avg ? sd / avg : 0;

  if (clicksMs.length >= 12 && avg < 120 && cv < 0.25) return "bot";
  if (clicksMs.length >= 14 && duration < 1200) return "bot";
  return "human";
}

//generator
function getTimestamps({ count, pattern = "human", durationMs = 2000 }){
  const start = Date.now();
  const times = [start];

  if (pattern === "bot") {
    const base = Math.max(35, Math.floor(durationMs / Math.max(1, count - 1)));
    for (let i = 1; i < count; i++) {
      const jitter = Math.floor(Math.random() * 8);
      times.push(times[i - 1] + base + jitter);
    }
  } else {
    for (let i = 1; i < count; i++) {
      const jitter = 180 + Math.floor(Math.random() * 1200);
      times.push(times[i - 1] + jitter);
    }
  }
  return times.map(ms => new Date(ms).toISOString());
}

//static
app.use(express.static("public"));

//POST /api/generate
app.post("/api/generate", async (req, res, next) => {
  try {
    const pattern = (req.query.pattern === "bot") ? "bot" : "human";
    const count = pattern === "bot"
      ? Math.floor(Math.random() * (28 - 12 + 1)) + 12
      : Math.floor(Math.random() * (14 - 3 + 1)) + 3;
    const durationMs = pattern === "bot"
      ? Math.floor(Math.random() * (2000 - 500 + 1)) + 500
      : Math.floor(Math.random() * (12000 - 1500 + 1)) + 1500;

    const clicks = getTimestamps({ count, pattern, durationMs });
    const event = { adId: `${pattern}_${Date.now()}`, clicks };
    const classification = classify(event);

    const domain = req.get("origin") || req.get("referer") || "demo.local";
    const userAgent = req.get("user-agent") || "unknown";
    const ip =
      (req.headers['x-forwarded-for']?.split(',')[0]?.trim()) ||
      req.ip || req.socket?.remoteAddress || "127.0.0.1";
    const browser = /Chrome|Chromium/i.test(userAgent) ? "Chrome"
                  : /Firefox/i.test(userAgent) ? "Firefox"
                  : /Safari/i.test(userAgent) ? "Safari"
                  : "Other";
    const country = "US";

    await pool.query(
      `INSERT INTO public.events (ad_id, clicks, classification, domain, user_agent, browser, ip, country)
       VALUES ($1, $2::jsonb, $3, $4, $5, $6, $7, $8)`,
      [event.adId, JSON.stringify(clicks), classification, domain, userAgent, browser, ip, country]
    );

    res.json({ status: "ok", classification, event, domain, userAgent, ip, browser, country });
  } catch (err) {
    next(err);
  }
});

//GET /api/events (latest 100)
app.get("/api/events", async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, ad_id, clicks, classification, domain, user_agent, browser, ip, country, created_at
       FROM public.events
       ORDER BY created_at DESC
       LIMIT 100`
    );
    res.json({ events: rows });
  } catch (err) {
    next(err);
  }
});

//GET /api/metrics (daily aggregates)
app.get("/api/metrics", async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT
         DATE_TRUNC('day', created_at)::date AS day,
         SUM(CASE WHEN classification = 'human' THEN 1 ELSE 0 END) AS human,
         SUM(CASE WHEN classification = 'bot'   THEN 1 ELSE 0 END) AS bot,
         COUNT(*) AS total
       FROM public.events
       GROUP BY day
       ORDER BY day`
    );

    const metrics = rows.map(r => {
      const total = Number(r.total) || 0;
      const bot = Number(r.bot) || 0;
      const human = Number(r.human) || 0;
      const fakeRate = total ? bot / total : 0;
      return { day: r.day, human, bot, total, fakeRate };
    });

    res.json({ metrics });
  } catch (err) {
    next(err);
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`server running. See events here: http://localhost:${port}/api/events`);
});
