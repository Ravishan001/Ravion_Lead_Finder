// Lead Finder search engine - JavaScript port of leadfinder.py (same scoring, reach and tiers).
import DATA from "./data.js";

export const { CATEGORIES, GROUPS, LABELS, ICONS, SRI_LANKA, CITY_NAMES } = DATA;

const SOCIAL_HOSTS = ["facebook.com", "fb.com", "fb.me", "instagram.com", "linktr.ee", "wa.me",
  "whatsapp.com", "tiktok.com", "youtube.com", "business.site", "sites.google.com"];
const GOOGLE_FIELDS = ["id", "displayName", "formattedAddress", "nationalPhoneNumber", "internationalPhoneNumber",
  "websiteUri", "rating", "userRatingCount", "businessStatus", "googleMapsUri", "primaryTypeDisplayName",
  "location", "priceLevel", "regularOpeningHours"].map((f) => "places." + f).join(",") + ",nextPageToken";
const PRICE_POINTS = { PRICE_LEVEL_FREE: 0, PRICE_LEVEL_INEXPENSIVE: 3, PRICE_LEVEL_MODERATE: 8,
  PRICE_LEVEL_EXPENSIVE: 13, PRICE_LEVEL_VERY_EXPENSIVE: 15 };
export const PRICE_LABEL = { PRICE_LEVEL_FREE: "Free", PRICE_LEVEL_INEXPENSIVE: "$", PRICE_LEVEL_MODERATE: "$$",
  PRICE_LEVEL_EXPENSIVE: "$$$", PRICE_LEVEL_VERY_EXPENSIVE: "$$$$" };
const TIERS = [[70, "A · Top"], [50, "B · Established"], [30, "C · Growing"], [0, "D · Small/New"]];
export const WEB_LABEL = { none: "No website", social_only: "FB/IG only", has_website: "Has website" };
const TIER_ORDER = { A: 0, B: 1, C: 2, D: 3 };

export function websiteStatus(url) {
  if (!url) return "none";
  let host = "";
  try { host = new URL(url.includes("://") ? url : "http://" + url).hostname.toLowerCase(); } catch { host = ""; }
  if (SOCIAL_HOSTS.some((h) => host === h || host.endsWith("." + h))) return "social_only";
  return "has_website";
}

export function normalizePhone(national, international = "") {
  const raw = String(international || national || "").replace(/\D/g, "");
  if (!raw) return { phone: "", isMobile: false, wa: "" };
  const local = raw.startsWith("94") ? "0" + raw.slice(2) : raw.startsWith("0") ? raw : "0" + raw;
  const isMobile = /^07[0-8]\d{7}$/.test(local);
  const phone = local.length === 10 ? `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}` : local;
  return { phone, isMobile, wa: isMobile ? `https://wa.me/94${local.slice(1)}` : "" };
}

function scoreLead(l) {
  let s = 0; const why = [];
  if (l.website_status === "none") { s += 40; why.push("website නෑ"); }
  else if (l.website_status === "social_only") { s += 35; why.push("FB/IG විතරයි"); }
  const reviews = l.reviews || 0;
  if (reviews) {
    s += Math.min(25, Math.trunc(Math.sqrt(reviews) * 2.5));
    if (reviews >= 50) why.push(`busy (${reviews} reviews)`);
  }
  const rating = l.rating || 0;
  if (rating >= 4.0) { s += 10; why.push(`rating ${Number.isInteger(rating) ? rating.toFixed(1) : rating}`); }
  if (l.is_mobile) { s += 10; why.push("WhatsApp number"); }
  else if (l.phone) s += 4;
  s += (CATEGORIES[l.category] || { w: 8 }).w;
  return [Math.min(100, s), why.join(", ")];
}

function parseHours(h) {
  if (!h) return [null, null];
  const days = new Set(); let close = 0;
  for (const p of h.periods || []) {
    const o = p.open || {}, c = p.close;
    if ("day" in o) days.add(o.day);
    if (c) close = Math.max(close, (c.hour || 0) + (c.day !== o.day ? 24 : 0));
    else close = 24;
  }
  return [days.size, close];
}

export function makeLead(category, city, source, pid, name, address, national, international, website,
  rating, reviews, maps, gtype = "", status = "OPERATIONAL", priceLevel = "", hours = null) {
  const ph = normalizePhone(national, international);
  const [days, close] = parseHours(hours);
  const l = {
    id: `${source}:${pid}`, name, category, type: gtype || category, city, address: address || "",
    phone: ph.phone, is_mobile: ph.isMobile, whatsapp: ph.wa, website: website || "",
    website_status: websiteStatus(website), rating: rating ?? null, reviews: reviews || 0, maps: maps || "",
    status, source, price_level: priceLevel || "", days_open: days, close_hour: close,
    pitch: (CATEGORIES[category] || {}).pitch || "",
  };
  [l.score, l.why] = scoreLead(l);
  return l;
}

function brandKey(name) {
  let n = String(name).toLowerCase();
  for (const c of CITY_NAMES) n = n.split(c.toLowerCase()).join("");
  n = n.replace(/\b(branch|salon|saloon|the|pvt|ltd|\(.*?\))\b/g, "");
  return n.replace(/[^a-z0-9]/g, "");
}

export function addReach(leads) {
  const brands = new Map();
  for (const l of leads) {
    const k = brandKey(l.name);
    if (k.length >= 4) {
      if (!brands.has(k)) brands.set(k, new Set());
      brands.get(k).add(l.address || l.id);
    }
  }
  for (const l of leads) {
    let s = 0; const notes = [];
    const v = l.reviews || 0;
    s += Math.min(50, (50 * Math.log10(1 + v)) / Math.log10(501));
    if (l.rating) {
      const m = 15, prior = 4.2;
      const br = (v * l.rating + m * prior) / (v + m);
      s += Math.max(0, Math.min(1, (br - 3.8) / 1.1)) * 20;
    }
    s += PRICE_POINTS[l.price_level] ?? 5;
    if (l.price_level === "PRICE_LEVEL_EXPENSIVE" || l.price_level === "PRICE_LEVEL_VERY_EXPENSIVE") notes.push("premium prices");
    const b = (brands.get(brandKey(l.name)) || new Set()).size || 1;
    l.branches = b;
    if (b >= 3) { s += 10; notes.push(`${b} branches`); }
    else if (b === 2) { s += 6; notes.push("2 branches"); }
    if (l.website_status !== "none") s += 5;
    if (l.days_open === 7) s += 3;
    if ((l.close_hour || 0) >= 20) s += 2;
    if (v >= 100) notes.push(`${v} reviews`);
    l.reach = Math.trunc(Math.min(100, pyRound(s)));
    l.tier = TIERS.find(([th]) => l.reach >= th)[1];
    l.reach_why = notes.join(", ");
  }
}

// Python's round() rounds halves to even
function pyRound(x) {
  const f = Math.floor(x), d = x - f;
  if (Math.abs(d - 0.5) < 1e-9) return f % 2 === 0 ? f : f + 1;
  return Math.round(x);
}

export function fullWhy(l) {
  return [l.why, l.reach_why].filter(Boolean).join(", ");
}

// One Google Text Search page. Returns {leads, next}
export async function googlePage(apiKey, category, city, pageToken) {
  const body = { textQuery: `${CATEGORIES[category].q} in ${city}, Sri Lanka`, regionCode: "LK",
    languageCode: "en", pageSize: 20 };
  if (pageToken) body.pageToken = pageToken;
  const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": GOOGLE_FIELDS },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const t = (await r.text()).slice(0, 300);
    const err = new Error(`Google API error ${r.status}: ${t}`);
    err.fatal = [400, 401, 403].includes(r.status);
    throw err;
  }
  const data = await r.json();
  const leads = (data.places || []).map((p) => makeLead(category, city, "google", p.id, p.displayName?.text || "",
    p.formattedAddress || "", p.nationalPhoneNumber || "", p.internationalPhoneNumber || "", p.websiteUri || "",
    p.rating, p.userRatingCount, p.googleMapsUri || "", p.primaryTypeDisplayName?.text || "",
    p.businessStatus || "OPERATIONAL", p.priceLevel || "", p.regularOpeningHours));
  return { leads, next: data.nextPageToken || null };
}

// Fake businesses for testing (no API key / no cost) - NOT real leads
export function demoLeads(category, city) {
  let seed = [...`${category}${city}`].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) % 100000) / 100000;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const words = { salon: ["Glamour", "Style Zone", "Hair Lounge", "Classic Cuts", "Royal Look"],
    rent_a_car: ["City Cabs Rent", "DriveX Rentals", "Lanka Wheels", "Yohan Rent A Car"],
    tattoo: ["Ink Zone", "Black Needle Tattoo"], cake_shop: ["Sweet Street Cakes", "Cake Corner", "Choco Bliss"] };
  return (words[category] || ["Sample Business A", "Sample Business B", "Sample Business C"]).map((w, i) => {
    const web = pick(["", "", "", "https://facebook.com/demo", "https://demo-site.lk"]);
    const mob = rnd() < 0.75;
    const ph = mob ? `07${Math.floor(rnd() * 9)}${1000000 + Math.floor(rnd() * 8999999)}` : `037${1000000 + Math.floor(rnd() * 8999999)}`;
    const rv = pick([0, 3, 12, 28, 45, 80, 150, 260, 420]);
    const close = pick([18, 19, 20, 21]);
    const nd = pick([6, 7]);
    const hrs = { periods: Array.from({ length: nd }, (_, d) => ({ open: { day: d, hour: 9 }, close: { day: d, hour: close } })) };
    return makeLead(category, city, "demo", `${category}-${city}-${i}`, `[DEMO] ${w} ${city}`, `No ${i + 1}, Main Street, ${city}`,
      ph, "", web, rv ? Math.round((3.6 + rnd() * 1.3) * 10) / 10 : null, rv, "https://maps.google.com",
      "", "OPERATIONAL", pick(["", "", "PRICE_LEVEL_INEXPENSIVE", "PRICE_LEVEL_MODERATE", "PRICE_LEVEL_EXPENSIVE"]), hrs);
  });
}

// Dedupe + reach + filter + sort (same rules as run_search in leadfinder.py)
export function finalize(raw, opts = {}) {
  const { minScore = 50, tiers = ["A", "B", "C", "D"], includeWithWebsite = false } = opts;
  const uniq = new Map();
  for (const l of raw) if (!uniq.has(l.id) || l.score > uniq.get(l.id).score) uniq.set(l.id, l);
  const all = [...uniq.values()];
  addReach(all);
  const tset = new Set(tiers.map((t) => String(t).toUpperCase()[0]));
  const kept = all.filter((l) => l.status === "OPERATIONAL" && (includeWithWebsite || l.website_status !== "has_website")
    && l.phone && l.score >= minScore && tset.has(l.tier[0]));
  kept.sort((a, b) => TIER_ORDER[a.tier[0]] - TIER_ORDER[b.tier[0]] || b.reach - a.reach || b.score - a.score);
  return { kept, found: all.length };
}
