// Ravion Lead Finder - Cloudflare Worker (API + app)
import APP_HTML from "./app.html";
import { CATEGORIES, GROUPS, LABELS, ICONS, SRI_LANKA, PRICE_LABEL, WEB_LABEL, googlePage, demoLeads,
  finalize, fullWhy } from "./core.js";

// (status saved on the lead, what you see in the dropdown, result group)
export const OUTCOMES = [
  ["No answer", "📵 Call එක ගත්තේ නෑ", "no_answer"],
  ["Call back", "⏰ පස්සේ call කරන්න කිව්වා", "pending"],
  ["Messaged", "💬 WhatsApp message එකක් යැව්වා", "messaged"],
  ["Interested", "👍 Interested - details යවන්න", "success"],
  ["Meeting", "📅 Meeting / Demo එකක් fix කළා", "success"],
  ["Won", "🎉 Sign up වුණා (Won)", "success"],
  ["Not interested", "👎 Interested නෑ", "fail"],
  ["Has a system", "🧩 දැනටමත් system / website එකක් තියෙනවා", "fail"],
  ["Wrong number", "❌ Wrong number / shop එක වහලා", "fail"],
];
const GROUP = Object.fromEntries(OUTCOMES.map(([s, , g]) => [s, g]));
Object.assign(GROUP, { "": "new", New: "new", Replied: "pending" });
const groupOf = (s) => GROUP[String(s || "").trim()] || "pending";
const AUTO_FOLLOWUP = { "No answer": 1, "Call back": 1, Messaged: 2, Interested: 2 };
const TZ = "Asia/Colombo";

// WhatsApp messages - one per business type (edit in the app: ⚙️ Settings → WhatsApp message).
// No fallback between types, so a tattoo shop never gets the rent-a-car videos.
const DEFAULT_WA_TEXT = "ආයුබෝවන් {name} 👋\nමම Ravishan, Ravion Studio එකෙන්. {type} වලට online booking, WhatsApp reminders, " +
  "mini website එකක් එක්ක එන app එකක් තමයි NopeQ. පොඩි videos දෙකක් එවන්නම් - බලලා කියන්නකෝ 🙏\n\n{video1}\n{video2}\n\n🌐 {link}";
function cleanTypes(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const s = (v, n) => String(v ?? "").slice(0, n);
  const key = (v) => (KEY_RE.test(String(v || "")) ? String(v) : "");
  const out = {};
  for (const [cat, t] of Object.entries(obj)) {
    if (!CATEGORIES[cat] || !t || typeof t !== "object") continue;
    out[cat] = { text: s(t.text, 2000), video1: s(t.video1, 500), video2: s(t.video2, 500), link: s(t.link, 500),
      v1key: key(t.v1key), v2key: key(t.v2key), v1name: s(t.v1name, 120), v2name: s(t.v2name, 120),
      imgkey: key(t.imgkey), ptitle: s(t.ptitle, 120) };
  }
  return JSON.stringify(out).length > 100000 ? null : out;
}
// old format (list of templates with types) → one entry per type
function migrateTemplates(list) {
  const out = {};
  for (const t of list || []) for (const c of t.types || []) if (CATEGORIES[c]) out[c] = { text: t.text, video1: t.video1, video2: t.video2, link: t.link };
  return out;
}
// stored file names: <type>-<1|2|img>-<time>.<ext>   (type "_all" = the shared preview image)
const KEY_RE = /^(?:[a-z_]+|_all)-(?:1|2|img)-\d+\.[a-z0-9]{2,5}$/;
const IMAGE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const VIDEO_TYPES = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "video/3gpp": "3gp" };
const COOKIE = "lf_session";

// --------------------------------------------------------------------------- small helpers
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });
const bad = (msg, status = 400) => json({ error: msg }, status);

function nowLK() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  const hour = parts.hour === "24" ? "00" : parts.hour;
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${hour}:${parts.minute}`, month: `${parts.year}-${parts.month}` };
}
function addDays(day, n) {
  const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" }[c]));
}
function timingSafeEq(a, b) {
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
async function makeSession(env) {
  const exp = Date.now() + 30 * 864e5;
  return `${exp}.${await hmac(env.APP_PASSWORD, "lf:" + exp)}`;
}
async function validSession(env, req) {
  const m = (req.headers.get("cookie") || "").match(new RegExp(`${COOKIE}=([^;]+)`));
  if (!m || !env.APP_PASSWORD) return false;
  const [exp, sig] = m[1].split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return timingSafeEq(sig, await hmac(env.APP_PASSWORD, "lf:" + exp));
}
const cookieHeader = (val, maxAge) => `${COOKIE}=${val}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

// --------------------------------------------------------------------------- CSV (for Google Sheet import)
function parseCSV(text) {
  const rows = []; let row = [], cell = "", q = false;
  text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const head = (rows.shift() || []).map((h) => h.trim());
  return rows.filter((r) => r.some((x) => String(x).trim())).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])));
}
const num = (v, d = 0) => { const n = parseFloat(String(v).replace(/,/g, "")); return Number.isFinite(n) ? n : d; };
const isoDay = (v) => { const s = String(v || "").trim(); if (!s) return ""; const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  const d = new Date(s); return isNaN(d) ? s : d.toISOString().slice(0, 10); };

// --------------------------------------------------------------------------- data access
const LEAD_AUTO = ["name", "category", "city", "address", "phone", "whatsapp", "website", "website_status", "rating",
  "reviews", "price", "branches", "reach", "tier", "lead_score", "why", "pitch", "maps", "source"];

function upsertStmt(db, l, day) {
  const cols = ["id", ...LEAD_AUTO, "first_found", "last_updated"];
  const vals = [l.id, l.name, l.category, l.city, l.address, l.phone, l.whatsapp, l.website, l.website_status,
    l.rating ?? null, l.reviews || 0, PRICE_LABEL[l.price_level] || "", l.branches || 1, l.reach || 0, l.tier,
    l.score || 0, fullWhy(l), l.pitch || "", l.maps || "", l.source || "google", day, day];
  return db.prepare(`INSERT INTO leads (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})
    ON CONFLICT(id) DO UPDATE SET ${[...LEAD_AUTO, "last_updated"].map((c) => `${c}=excluded.${c}`).join(", ")}`).bind(...vals);
}

async function batch(db, stmts, size = 80) {
  for (let i = 0; i < stmts.length; i += size) await db.batch(stmts.slice(i, i + size));
}

async function getSetting(env, key, dflt) {
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key=?").bind(key).first();
  return r ? r.value : dflt;
}

// --------------------------------------------------------------------------- API
async function api(req, env, path) {
  const db = env.DB;
  const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};

  if (path === "/api/login" && req.method === "POST") {
    if (!env.APP_PASSWORD) return bad("APP_PASSWORD secret එක set කරලා නෑ (Deploy.bat ආයෙත් run කරන්න)", 500);
    await sleep(400);
    if (!timingSafeEq(String(body.password || ""), env.APP_PASSWORD)) return bad("Password එක වැරදියි", 401);
    return json({ ok: true }, 200, { "set-cookie": cookieHeader(await makeSession(env), 30 * 86400) });
  }
  if (path === "/api/logout") return json({ ok: true }, 200, { "set-cookie": cookieHeader("", 0) });
  if (!(await validSession(env, req))) return bad("login", 401);

  const { day, time, month } = nowLK();

  if (path === "/api/config") {
    const goal = Number(await getSetting(env, "daily_goal", "30"));
    let waTypes = {};
    try { waTypes = JSON.parse(await getSetting(env, "wa_types", "null")) || null; } catch { waTypes = null; }
    if (!waTypes) { try { waTypes = migrateTemplates(JSON.parse(await getSetting(env, "wa_templates", "[]"))); } catch { waTypes = {}; } }
    const waOpen = await getSetting(env, "wa_open", "wa.me");
    const waOpener = await getSetting(env, "wa_opener", "ආයුබෝවන් 🙏");
    const waOpenerOn = (await getSetting(env, "wa_opener_on", "1")) === "1";
    const waPreviewImg = await getSetting(env, "wa_preview_img", "");
    const publicBase = (env.PUBLIC_BASE || new URL(req.url).origin).replace(/\/$/, "");
    const g = await db.prepare("SELECT COALESCE(SUM(calls),0) AS n FROM searches WHERE month=? AND source='google'").bind(month).first();
    return json({ today: day, goal, waTypes, waDefaultText: DEFAULT_WA_TEXT, waOpen, waOpener, waOpenerOn, waPreviewImg, publicBase, hasVideoStore: !!env.VIDEOS, googleCallsMonth: g.n, hasApiKey: !!env.GOOGLE_MAPS_API_KEY,
      CATEGORIES, GROUPS, LABELS, ICONS, SRI_LANKA, OUTCOMES, WEB_LABEL });
  }

  if (path === "/api/leads") {
    const { results } = await db.prepare("SELECT * FROM leads").all();
    return json({ leads: results });
  }

  if (path === "/api/calls") {
    const since = new URL(req.url).searchParams.get("since") || "0000";
    const { results } = await db.prepare("SELECT * FROM calls WHERE day >= ? ORDER BY day, time, id").bind(since).all();
    return json({ calls: results });
  }

  if (path === "/api/call" && req.method === "POST") {
    const { id, outcome, note = "" } = body;
    let followup = body.followup || "";
    if (!GROUP[outcome] || outcome === "New") return bad("Result එක තෝරන්න");
    const lead = await db.prepare("SELECT * FROM leads WHERE id=?").bind(id).first();
    if (!lead) return bad("මේ lead එක හම්බුණේ නෑ", 404);
    if (!followup && AUTO_FOLLOWUP[outcome]) followup = addDays(day, AUTO_FOLLOWUP[outcome]);
    const entry = `${day} ${outcome}${note.trim() ? ": " + note.trim() : ""}`;
    const notes = entry + (lead.notes ? ` | ${lead.notes}` : "");
    await db.batch([
      db.prepare("UPDATE leads SET status=?, contacted_on=?, next_followup=?, notes=? WHERE id=?")
        .bind(outcome, day, followup, notes, id),
      db.prepare(`INSERT OR IGNORE INTO calls (day,time,lead_id,business,category,city,phone,tier,outcome,result,note,followup)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).bind(day, time, id, lead.name, lead.category, lead.city, lead.phone, lead.tier,
        outcome, groupOf(outcome), note.trim(), followup),
    ]);
    const updated = await db.prepare("SELECT * FROM leads WHERE id=?").bind(id).first();
    return json({ ok: true, lead: updated });
  }

  if (path === "/api/search/step" && req.method === "POST") {
    const { category, city, source = "google" } = body;
    const pages = Math.max(1, Math.min(3, Number(body.pages) || 2));
    if (!CATEGORIES[category]) return bad("Unknown category");
    if (!city) return bad("City නෑ");
    if (source === "demo") return json({ raw: demoLeads(category, city), calls: 0 });
    if (!env.GOOGLE_MAPS_API_KEY) return bad("GOOGLE_MAPS_API_KEY secret එක set කරලා නෑ", 500);
    let token = null, calls = 0; const raw = [];
    try {
      for (let p = 0; p < pages; p++) {
        if (p) await sleep(2000);                     // next page token needs a moment
        const r = await googlePage(env.GOOGLE_MAPS_API_KEY, category, city, token);
        calls++; raw.push(...r.leads); token = r.next;
        if (!token) break;
      }
    } catch (e) {
      return json({ raw, calls, error: e.message, fatal: !!e.fatal }, e.fatal ? 502 : 200);
    }
    return json({ raw, calls });
  }

  if (path === "/api/search/save" && req.method === "POST") {
    const raw = Array.isArray(body.raw) ? body.raw : [];
    const { kept, found } = finalize(raw, { minScore: Number(body.minScore ?? 50), tiers: body.tiers || ["A", "B", "C", "D"],
      includeWithWebsite: !!body.includeWithWebsite });
    const existing = new Set();
    const ids = kept.map((l) => l.id);
    for (let i = 0; i < ids.length; i += 200) {
      const { results } = await db.prepare("SELECT id FROM leads WHERE id IN (SELECT value FROM json_each(?))")
        .bind(JSON.stringify(ids.slice(i, i + 200))).all();
      results.forEach((r) => existing.add(r.id));
    }
    await batch(db, kept.map((l) => upsertStmt(db, l, day)));
    const added = kept.filter((l) => !existing.has(l.id)).length;
    await db.prepare("INSERT INTO searches (ts,month,source,categories,cities,calls,found,kept,added) VALUES (?,?,?,?,?,?,?,?,?)")
      .bind(`${day} ${time}`, month, body.source || "google", (body.categories || []).join(","), (body.cities || []).join(","),
        Number(body.calls) || 0, found, kept.length, added).run();
    const counts = { A: 0, B: 0, C: 0, D: 0 };
    kept.forEach((l) => counts[l.tier[0]]++);
    return json({ found, kept: kept.map((l) => ({ ...l, isNew: !existing.has(l.id), whyFull: fullWhy(l) })), counts, added });
  }

  // upload a video for a business type's WhatsApp message → R2, public at /v/<key>
  if (path === "/api/video" && req.method === "PUT") {
    if (!env.VIDEOS) return bad("Video storage (R2) set up කරලා නෑ - Deploy.bat ආයෙත් run කරන්න", 500);
    const q = new URL(req.url).searchParams;
    const cat = q.get("cat"), slot = q.get("slot");
    if (!(CATEGORIES[cat] || (cat === "_all" && slot === "img")) || !["1", "2", "img"].includes(slot)) return bad("Type / slot වැරදියි");
    const ctype = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const isImg = slot === "img";
    const ext = (isImg ? IMAGE_TYPES : VIDEO_TYPES)[ctype];
    if (!ext) return bad(isImg ? "Image එකක් විතරයි (jpg / png / webp)" : "Video file එකක් විතරයි (mp4 / mov / webm)");
    const len = Number(req.headers.get("content-length") || 0);
    if (!len) return bad("File එක හිස්");
    if (isImg && len > 5 * 1024 * 1024) return bad("Image එක 5MB ට අඩු වෙන්න ඕන (300KB ට අඩු නම් WhatsApp එකේ හොඳට පේනවා)");
    if (len > 95 * 1024 * 1024) return bad("Video එක 95MB ට වඩා ලොකුයි - පොඩි කරලා upload කරන්න");
    const key = `${cat}-${slot}-${Date.now()}.${ext}`;
    await env.VIDEOS.put(key, req.body, { httpMetadata: { contentType: ctype, cacheControl: "public, max-age=31536000, immutable" } });
    const old = q.get("old");
    if (old && KEY_RE.test(old) && old !== key) await env.VIDEOS.delete(old);
    return json({ ok: true, key, url: `${(env.PUBLIC_BASE || new URL(req.url).origin).replace(/\/$/, "")}/v/${key}`, size: len });
  }
  if (path === "/api/video/delete" && req.method === "POST") {
    if (env.VIDEOS && KEY_RE.test(String(body.key || ""))) await env.VIDEOS.delete(body.key);
    return json({ ok: true });
  }

  if (path === "/api/settings" && req.method === "POST") {
    if (body.daily_goal) await db.prepare("INSERT INTO settings (key,value) VALUES ('daily_goal',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
      .bind(String(Math.max(1, Math.min(500, Number(body.daily_goal) || 30)))).run();
    const put = (k, v) => db.prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(k, v).run();
    if (body.wa_types !== undefined) {
      const t = cleanTypes(body.wa_types);
      if (!t) return bad("WhatsApp messages save කරන්න බැරි වුණා (data වැරදියි)");
      await put("wa_types", JSON.stringify(t));
    }
    if (body.wa_open !== undefined) await put("wa_open", body.wa_open === "app" ? "app" : "wa.me");
    if (body.wa_opener !== undefined) await put("wa_opener", String(body.wa_opener).slice(0, 300));
    if (body.wa_preview_img !== undefined) await put("wa_preview_img", KEY_RE.test(String(body.wa_preview_img)) ? body.wa_preview_img : "");
    if (body.wa_opener_on !== undefined) await put("wa_opener_on", body.wa_opener_on ? "1" : "0");
    return json({ ok: true });
  }

  if (path === "/api/import" && req.method === "POST") {
    const rows = parseCSV(String(body.csv || ""));
    if (!rows.length) return bad("CSV එකේ rows නෑ");
    if (body.kind === "calls") {
      const stmts = rows.filter((r) => r.Date && r.Outcome).map((r) => db.prepare(
        `INSERT OR IGNORE INTO calls (day,time,lead_id,business,category,city,phone,tier,outcome,result,note,followup)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).bind(isoDay(r.Date), r.Time || "", r.ID || "", r.Business || "", r.Category || "",
        r.City || "", r.Phone || "", r.Tier || "", r.Outcome, r.Result || groupOf(r.Outcome), r.Note || "", isoDay(r["Follow-up"])));
      await batch(db, stmts);
      return json({ ok: true, imported: stmts.length });
    }
    if (!("ID" in rows[0]) || !("Business" in rows[0])) return bad("මේක Sheet එකේ 'All Leads' tab එකේ CSV එක නෙමෙයි (ID / Business columns නෑ)");
    const webBack = { "No website": "none", "FB/IG only": "social_only", "Has website": "has_website" };
    const stmts = rows.filter((r) => r.ID && r.Business).map((r) => db.prepare(
      `INSERT INTO leads (id,name,category,city,address,phone,whatsapp,website,website_status,rating,reviews,price,branches,reach,
        tier,lead_score,why,pitch,maps,source,first_found,last_updated,status,contacted_on,next_followup,notes)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
        status = CASE WHEN leads.status IN ('New','') THEN excluded.status ELSE leads.status END,
        contacted_on = CASE WHEN leads.contacted_on='' THEN excluded.contacted_on ELSE leads.contacted_on END,
        next_followup = CASE WHEN leads.next_followup='' THEN excluded.next_followup ELSE leads.next_followup END,
        notes = CASE WHEN leads.notes='' THEN excluded.notes ELSE leads.notes END`).bind(
      r.ID, r.Business, r.Category || "other", r.City || "", r.Address || "", r.Phone || "", r.WhatsApp || "",
      r["Website URL"] || "", webBack[r.Website] || "none", r.Rating ? num(r.Rating) : null, num(r.Reviews), r.Price || "",
      num(r.Branches, 1), num(r.Reach), r.Tier || "D · Small/New", num(r["Lead score"]), r.Why || "", r["Pitch idea"] || "",
      r["Google Maps"] || "", r.Source || "google", isoDay(r["First found"]) || day, isoDay(r["Last updated"]) || day,
      r.Status || "New", isoDay(r["Contacted on"]), isoDay(r["Next follow-up"]), r.Notes || ""));
    await batch(db, stmts);
    return json({ ok: true, imported: stmts.length });
  }

  return bad("Not found", 404);
}

// --------------------------------------------------------------------------- public video files (for the WhatsApp links)
async function serveVideo(req, env, key) {
  if (!env.VIDEOS || !KEY_RE.test(key)) return new Response("Not found", { status: 404 });
  const ranged = req.headers.has("range");
  const obj = await env.VIDEOS.get(key, ranged ? { range: req.headers } : {});
  if (!obj) return new Response("Not found", { status: 404 });
  const h = new Headers();
  obj.writeHttpMetadata(h);
  h.set("etag", obj.httpEtag); h.set("accept-ranges", "bytes");
  if (ranged && obj.range) {
    const r = obj.range;
    const offset = "suffix" in r ? obj.size - r.suffix : (r.offset ?? 0);
    const length = "suffix" in r ? r.suffix : (r.length ?? obj.size - offset);
    h.set("content-range", `bytes ${offset}-${offset + length - 1}/${obj.size}`);
    h.set("content-length", String(length));
    return new Response(req.method === "HEAD" ? null : obj.body, { status: 206, headers: h });
  }
  h.set("content-length", String(obj.size));
  return new Response(req.method === "HEAD" ? null : obj.body, { headers: h });
}

// --------------------------------------------------------------------------- public watch page: a nice link preview in WhatsApp
async function watchPage(req, env, key) {
  if (!KEY_RE.test(key) || /-img-/.test(key)) return new Response("Not found", { status: 404 });
  const cat = key.split("-")[0];
  let t = {}, gimg = "";
  try { t = (JSON.parse(await getSetting(env, "wa_types", "{}")) || {})[cat] || {}; gimg = await getSetting(env, "wa_preview_img", ""); } catch {}
  const base = (env.PUBLIC_BASE || new URL(req.url).origin).replace(/\/$/, "");
  const e = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const title = t.ptitle || `NopeQ – ${LABELS[cat] || "Business"} booking app`;
  const img = t.imgkey || gimg ? `${base}/v/${t.imgkey || gimg}` : "";
  const vid = `${base}/v/${key}`;
  const link = t.link || env.PUBLIC_HOME || "https://nopeq.com";
  const html = `<!DOCTYPE html><html lang="si"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${e(title)}</title><meta property="og:type" content="video.other"><meta property="og:title" content="${e(title)}">
<meta property="og:description" content="Video එක බලන්න ▶ · ${e(link.replace(/^https?:\/\//, ""))}"><meta property="og:url" content="${e(base + "/w/" + key)}">
${img ? `<meta property="og:image" content="${e(img)}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${e(img)}">` : ""}
<meta property="og:video" content="${e(vid)}"><meta property="og:site_name" content="NopeQ">
<style>body{margin:0;background:#0b1220;color:#e2e8f0;font-family:system-ui,"Noto Sans Sinhala",sans-serif;display:flex;flex-direction:column;align-items:center;min-height:100vh}
main{width:min(720px,100%);padding:18px;box-sizing:border-box}h1{font-size:1.25rem;margin:6px 0 14px}video{width:100%;border-radius:14px;background:#000;max-height:78vh}
a.b{display:block;text-align:center;margin-top:16px;background:#7a3cf0;color:#fff;text-decoration:none;padding:14px;border-radius:12px;font-weight:700}</style></head>
<body><main><h1>${e(title)}</h1><video src="${e(vid)}" controls playsinline autoplay muted ${img ? `poster="${e(img)}"` : ""}></video>
<a class="b" href="${e(link)}">${e(link.replace(/^https?:\/\//, "").replace(/\/$/, ""))} බලන්න →</a></main></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } });
}

// --------------------------------------------------------------------------- static bits for "install as app"
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#0b1220"/>
<circle cx="222" cy="222" r="118" fill="none" stroke="#f97316" stroke-width="44"/><path d="M308 308l104 104" stroke="#fbbf24" stroke-width="52" stroke-linecap="round"/>
<circle cx="222" cy="222" r="44" fill="#fbbf24"/></svg>`;
const MANIFEST = { name: "Ravion Lead Finder", short_name: "Lead Finder", start_url: "/", scope: "/", display: "standalone",
  background_color: "#0b1220", theme_color: "#0b1220",
  icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }] };
const SW = `self.addEventListener("install",e=>self.skipWaiting());self.addEventListener("activate",e=>self.clients.claim());
self.addEventListener("fetch",e=>{});`;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    try {
      if (p.startsWith("/v/")) return await serveVideo(req, env, p.slice(3));
      if (p.startsWith("/w/")) return await watchPage(req, env, p.slice(3));
      // the public NopeQ link domain (e.g. go.nopeq.com) only shows videos - everything else goes to the main site
      if (env.PUBLIC_HOST && url.hostname === env.PUBLIC_HOST) return Response.redirect(env.PUBLIC_HOME || "https://nopeq.com", 302);
      if (p.startsWith("/api/")) return await api(req, env, p);
      if (p === "/icon.svg") return new Response(ICON, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } });
      if (p === "/manifest.webmanifest") return json(MANIFEST, 200, { "content-type": "application/manifest+json" });
      if (p === "/sw.js") return new Response(SW, { headers: { "content-type": "text/javascript" } });
      return new Response(APP_HTML, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache",
        "referrer-policy": "same-origin" } });
    } catch (e) {
      return bad(`Server error: ${e.message}`, 500);
    }
  },
};
