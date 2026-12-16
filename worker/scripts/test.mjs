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
// WhatsApp message templates
let wc = await call("/api/config"); assert(wc.waTemplates.length >= 1 && wc.waTemplates[0].text.includes("{name}"), "default WhatsApp template");
await call("/api/settings", { wa_open: "app", wa_templates: [{ name: "Rent", types: ["rent_a_car", "bogus"], text: "Hi {name}", video1: "https://youtu.be/a", video2: "", link: "https://nopeq.com" }] });
wc = await call("/api/config");
assert(wc.waOpen === "app" && wc.waTemplates[0].types.join() === "rent_a_car" && wc.waTemplates[0].video1 === "https://youtu.be/a", "WhatsApp template saved (unknown type dropped)");
r = await fetch(B + "/api/settings", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ wa_templates: [] }) });
assert(r.status === 400, "empty template list refused");
console.log("ALL API TESTS PASSED", nImp, L.length);
