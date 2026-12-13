# Ravion Lead Finder - Cloudflare Worker (v2)

The Lead Finder as one web app on `lead-finder.<your-subdomain>.workers.dev`:
**Dashboard · Find leads · Call list · Reports · Settings**. Data lives in Cloudflare D1 (`ravion-leads`).
Installable as an app (PC / iPhone / Android). Password protected.

## Deploy (first time and every update)
Double-click **Deploy.bat** (needs Node.js). It will:
1. log in to Cloudflare (browser opens once),
2. create the D1 database `ravion-leads` (first time only) and its tables,
3. deploy the Worker and print the link,
4. ask for 2 secrets: `APP_PASSWORD` (to open the app) and `GOOGLE_MAPS_API_KEY`.

## Move your Google Sheet data in (once)
Sheet → **All Leads** tab → File → Download → CSV. App → ⚙️ Settings → Import. (Same for the **Call Log** tab.)

## Local test
```
npm install
echo APP_PASSWORD=test123> .dev.vars
npx wrangler d1 migrations apply ravion-leads --local
npx wrangler dev          # http://127.0.0.1:8787  (password test123, use "Demo" source)
npm test                  # in a second window
```
Search scoring / tiers are a 1:1 port of `leadfinder.py` (`src/core.js`, data in `src/data.js`).
