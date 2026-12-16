// API test - run against a LOCAL dev server only (it imports demo data):  npx wrangler dev  then  npm test
import fs from "fs";
const B = process.env.LF_URL || "http://127.0.0.1:8787"; const PW = process.env.LF_PASSWORD || "test123"; let cookie = "";
if (!/127\.0\.0\.1|localhost/.test(B) && !process.env.LF_FORCE) { console.error("Refusing: this test writes demo data. Use it on a local dev server only."); process.exit(1); }
async function call(path, body) {
  const r = await fetch(B + path, body === undefined ? { headers: { cookie } } : { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
  const sc = r.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
  const j = await r.json(); if (!r.ok && !j.raw) throw new Error(path + " " + r.status + " " + JSON.stringify(j)); return j;
}
const assert = (c, m) => { if (!c) throw new Error("FAIL " + m); console.log("ok -", m); };
let r = await fetch(B + "/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: '{"password":"bad"}' });
assert(r.status === 401, "wrong password refused");
await call("/api/login", { password: PW });
// import
let im = await call("/api/import", { kind: "leads", csv: fs.readFileSync(new URL("./fixtures/all_leads.csv", import.meta.url), "utf8") });
assert(im.imported > 30, "import leads " + im.imported);
im = await call("/api/import", { kind: "calls", csv: fs.readFileSync(new URL("./fixtures/call_log.csv", import.meta.url), "utf8") });
assert(im.imported > 5, "import calls " + im.imported);
im = await call("/api/import", { kind: "calls", csv: fs.readFileSync(new URL("./fixtures/call_log.csv", import.meta.url), "utf8") });
let c1 = (await call("/api/calls")).calls.length; assert(c1 === im.imported, "re-import calls makes no duplicates (" + c1 + ")");
let L = (await call("/api/leads")).leads; const nImp = L.length;
const someDone = L.find(l => l.status !== "New"); assert(someDone && someDone.notes, "imported statuses/notes kept");
// demo search
const raw = []; let calls = 0;
for (const cat of ["rent_a_car", "salon", "tattoo"]) for (const city of ["Kuliyapitiya", "Kurunegala"]) {
  const s = await call("/api/search/step", { category: cat, city, source: "demo", pages: 2 }); raw.push(...s.raw); calls += s.calls; }
assert(raw.length > 10, "demo raw " + raw.length);
const sv = await call("/api/search/save", { raw, minScore: 50, tiers: ["A","B","C","D"], source: "demo", categories: ["x"], cities: ["y"], calls });
assert(sv.kept.length > 0 && sv.added > 0 && sv.added <= sv.kept.length, `save kept ${sv.kept.length} added ${sv.added}`);
const sv2 = await call("/api/search/save", { raw, minScore: 50, source: "demo", calls: 0 });
assert(sv2.added === 0, "second save adds 0 (dedupe)");
// save a call
const lead = sv.kept[0];
const cr = await call("/api/call", { id: lead.id, outcome: "No answer", note: "test note", followup: "" });
assert(cr.lead.status === "No answer" && cr.lead.next_followup && cr.lead.notes.includes("test note"), "call saved + auto follow-up " + cr.lead.next_followup);
// re-search must keep my status
await call("/api/search/save", { raw, minScore: 50, source: "demo", calls: 0 });
L = (await call("/api/leads")).leads;
assert(L.find(l => l.id === lead.id).status === "No answer", "new search keeps saved status");
const cl = (await call("/api/calls")).calls; assert(cl.at(-1).outcome === "No answer" && cl.at(-1).result === "no_answer", "call logged");
let bad = await fetch(B + "/api/call", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ id: lead.id, outcome: "Hack" }) });
assert(bad.status === 400, "bad outcome refused");
await call("/api/settings", { daily_goal: 40 }); assert((await call("/api/config")).goal === 40, "goal saved");
const cfg = await call("/api/config"); assert(cfg.OUTCOMES.length === 9, "config outcomes");
r = await fetch(B + "/api/leads"); assert(r.status === 401, "no cookie = 401");
// WhatsApp messages per business type + video upload
let wc = await call("/api/config"); assert(wc.waDefaultText.includes("{name}") && typeof wc.waTypes === "object", "WhatsApp config");
const vid = new Uint8Array(4096).map((_, i) => i % 256);
let up = await fetch(B + "/api/video?cat=rent_a_car&slot=1", { method: "PUT", headers: { cookie, "content-type": "video/mp4" }, body: vid });
const uj = await up.json(); assert(up.status === 200 && /^rent_a_car-1-\d+\.mp4$/.test(uj.key), "video uploaded " + (uj.key || uj.error));
let vr = await fetch(B + "/v/" + uj.key, { headers: { range: "bytes=10-19" } });
const part = new Uint8Array(await vr.arrayBuffer());
assert(vr.status === 206 && part.length === 10 && part[0] === 10 && vr.headers.get("content-range") === "bytes 10-19/4096", "video plays with range (public link)");
vr = await fetch(B + "/v/" + uj.key); assert(vr.status === 200 && (await vr.arrayBuffer()).byteLength === 4096, "video full download");
bad = await fetch(B + "/api/video?cat=rent_a_car&slot=1", { method: "PUT", headers: { cookie, "content-type": "text/html" }, body: "x" });
assert(bad.status === 400, "non-video upload refused");
bad = await fetch(B + "/api/video?cat=rent_a_car&slot=1", { method: "PUT", headers: { "content-type": "video/mp4" }, body: vid });
assert(bad.status === 401, "upload needs login");
await call("/api/settings", { wa_open: "app", wa_types: { rent_a_car: { text: "Hi {name}", video1: uj.url, v1key: uj.key, v1name: "car.mp4", video2: "https://youtu.be/b", link: "https://nopeq.com" },
  tattoo: { text: "Tattoo {name}", video1: "https://youtu.be/t" }, bogus: { text: "x" } } });
wc = await call("/api/config");
assert(wc.waOpen === "app" && wc.waTypes.rent_a_car.v1key === uj.key && wc.waTypes.tattoo.video1 === "https://youtu.be/t" && !wc.waTypes.bogus,
  "per-type messages saved (rent a car ≠ tattoo, unknown type dropped)");
assert(wc.waOpenerOn === true && wc.waOpener, "Hi-first message on by default");
await call("/api/settings", { wa_opener_on: false, wa_opener: "Hello 🙏" }); wc = await call("/api/config");
assert(wc.waOpenerOn === false && wc.waOpener === "Hello 🙏", "Hi-first setting saved");
await call("/api/settings", { wa_opener_on: true });
// preview image + NopeQ watch page
up = await fetch(B + "/api/video?cat=_all&slot=img", { method: "PUT", headers: { cookie, "content-type": "image/png" }, body: new Uint8Array(500) });
const ij = await up.json(); assert(up.status === 200 && /^_all-img-\d+\.png$/.test(ij.key), "preview image uploaded");
await call("/api/settings", { wa_preview_img: ij.key });
bad = await fetch(B + "/api/video?cat=_all&slot=1", { method: "PUT", headers: { cookie, "content-type": "video/mp4" }, body: vid });
assert(bad.status === 400, "_all only takes an image");
let wp = await fetch(B + "/w/" + uj.key); const wh = await wp.text();
assert(wp.status === 200 && wh.includes('property="og:image"') && wh.includes(ij.key) && wh.includes("NopeQ") && wh.includes("/v/" + uj.key), "watch page has NopeQ preview (og:image + video)");
wp = await fetch(B + "/w/" + ij.key); assert(wp.status === 404, "no watch page for an image");
await call("/api/video/delete", { key: uj.key });
vr = await fetch(B + "/v/" + uj.key); assert(vr.status === 404, "deleted video gone");
console.log("ALL API TESTS PASSED", nImp, L.length);
