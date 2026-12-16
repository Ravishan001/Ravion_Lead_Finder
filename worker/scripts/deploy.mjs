// One-click deploy: D1 database, tables, secrets, Worker.  Run:  node scripts/deploy.mjs  (or Deploy.bat)
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import readline from "node:readline/promises";

const DB = "ravion-leads";
const run = (args, opts = {}) => spawnSync("npx", ["wrangler", ...args], { shell: true, encoding: "utf8", ...opts });
const live = (args) => { const r = run(args, { stdio: "inherit" }); if (r.status !== 0) throw new Error("wrangler " + args.join(" ") + " failed"); };
const step = (s) => console.log(`\n=== ${s}`);

step("1/5  Cloudflare login check");
if (!/You are logged in|associated with the email/i.test(run(["whoami"]).stdout || "")) {
  console.log("Cloudflare login එකට browser එකක් open වෙනවා - Allow ඔබන්න.");
  live(["login"]);
}

step("2/5  D1 database '" + DB + "'");
const findDb = () => { try { return JSON.parse(run(["d1", "list", "--json"]).stdout || "[]").find((d) => d.name === DB); } catch { return null; } };
let db = findDb();
if (!db) { live(["d1", "create", DB]); db = findDb(); }
if (!db) throw new Error("D1 database එක හම්බුණේ නෑ");
const id = db.uuid || db.database_id || db.id;
const toml = fs.readFileSync("wrangler.toml", "utf8").replace(/database_id = ".*"/, `database_id = "${id}"`);
fs.writeFileSync("wrangler.toml", toml);
console.log("database_id =", id);

step("3/5  Tables (migrations) + video storage");
const BUCKET = "ravion-lead-videos";
const bl = run(["r2", "bucket", "list"]);
if (!(bl.stdout || "").includes(BUCKET)) {
  const c = run(["r2", "bucket", "create", BUCKET], { stdio: ["inherit", "pipe", "pipe"] });
  const out = (c.stdout || "") + (c.stderr || "");
  if (c.status !== 0 && !/already exists/i.test(out)) {
    console.log(out);
    console.log("\n⚠️  R2 (video storage) enable කරලා නෑ. Cloudflare dashboard → R2 Object Storage → 'Purchase R2 / Enable' කරලා (free 10GB)" +
      "\n    ඊට පස්සේ Deploy.bat ආයෙත් run කරන්න.\n");
    process.exit(1);
  }
  console.log("R2 bucket created:", BUCKET);
}
live(["d1", "migrations", "apply", DB, "--remote"]);

step("4/5  Deploy Worker");
const dep = run(["deploy"], { stdio: ["inherit", "pipe", "inherit"] });
process.stdout.write(dep.stdout || "");
if (dep.status !== 0) {
  console.log("\n⚠️  Deploy fail වුණා. Error එකේ 'go.nopeq.com' / custom domain / zone ගැන කියනවා නම්:" +
    "\n    - nopeq.com මේ Cloudflare account එකේමද කියලා බලන්න" +
    "\n    - DNS එකේ 'go' කියලා record එකක් දැනටමත් තියෙනවා නම් ඒක delete කරලා ආයෙත් run කරන්න\n");
  throw new Error("deploy failed");
}
const url = (dep.stdout.match(/https:\/\/[^\s]+workers\.dev/) || [])[0];

step("5/5  Secrets");
let have = [];
try { have = JSON.parse(run(["secret", "list"]).stdout || "[]").map((s) => s.name); } catch {}
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
for (const [name, help] of [["APP_PASSWORD", "App එක open කරන්න password එකක් (ඔයාට මතක තියෙන එකක්)"],
  ["GOOGLE_MAPS_API_KEY", "Google Maps API key එක (AIza... වලින් පටන් ගන්න එක)"]]) {
  if (have.includes(name)) {
    const a = (await rl.question(`${name} දැනටමත් set කරලා. වෙනස් කරන්නද? (y/N) `)).trim().toLowerCase();
    if (a !== "y") continue;
  }
  const v = (await rl.question(`${help}\n${name} = `)).trim();
  if (!v) { console.log("  (හිස් - skip කළා)"); continue; }
  const r = spawnSync("npx", ["wrangler", "secret", "put", name], { shell: true, input: v, encoding: "utf8" });
  console.log(r.status === 0 ? `  ✓ ${name} saved` : `  ✗ ${name} failed: ${r.stderr}`);
}
rl.close();

console.log(`\n✅ ඉවරයි!  App link: ${url || "(wrangler output එක බලන්න)"}\n`);
