# Launch decisions: Discogs terms, places provider, name, coverage, hosting

Status: **decided** for #46 (researched and approved 2026-10-24). The custom domain and USPTO search
wait until before the public launch.

**The short version:** Discogs' API terms are stricter than SPEC.md assumes. Content from the API
can't be shown if it's more than 6 hours behind Discogs, and shop inventory counts as restricted
"Marketplace Data". So the catalog should come from Discogs' CC0 monthly dumps, and shop stock
needs a much faster refresh than "once a day". Google Places doesn't fit the planned non-Google
map or the permanent `stores` table; for 20–40 hand-mapped shops, use OpenStreetMap or Foursquare's
open dataset plus manual checks. The app is open US-wide, with shop mapping starting in one area
(Connecticut first). The custom domain is deferred: launch on the Vercel and Railway
addresses (`binhopper.com` is already registered). The browser reaches the API through a Vercel
`/api` proxy so sign-in cookies stay first-party, Binhopper stays free for users, and until v1 ships
only a staging environment is hosted (section 5).

## 1. Discogs API terms: caching data and images

What the [API Terms of Use][discogs-tou] (last updated May 27, 2025) say, and what it means here:

| Topic | What the terms say | Impact on Binhopper |
| --- | --- | --- |
| Freshness | "You may not display in any format or to any audience the Content if it is more than six (6) hours older than the information on Our online properties" | SPEC's daily inventory sync and 30-day catalog refresh both break this for API data |
| Caching | "You may not cache or store the Content longer than is necessary to provide a service to Your application's users" | API responses are a short-lived cache, not our database |
| CC0 data | Release titles, track listings, barcodes, credits, artist and label names are "CC0 Data" | Catalog fields we need are CC0, but taking them through the API still binds us to the 6-hour rule |
| Restricted data | "Marketplace Data" (inventory, pricing, sales history) and "Discogs User Data" are restricted, not CC0 | Shop inventory synced from Discogs sellers (#90) is restricted data |
| Images | User-contributed images must be public domain, CC0, or used under fair use; images are not in the CC0 list | Don't copy or re-host cover images; treat them as third-party content |
| Notices | App-wide: "This application uses Discogs' API but is not affiliated with, sponsored or endorsed by Discogs…". Next to any Discogs data: "Data provided by Discogs.", linked to the discogs.com page, without `nofollow` | UI work on album pages and store cards (#35, #36) |
| Money | Commercial use is generally allowed, but not "charging a fee to use or access any part of Your application that integrates with Our API… if we provide that access to users free of charge, without Our express written permission"; no restricted data on ad platforms | Keep Binhopper free, or get written permission before charging |
| Rate limit | 60 requests/min authenticated, 25 unauthenticated, per IP; send a unique User-Agent (as given in copies of the [API docs][discogs-ratelimit]; discogs.com blocks automated reads of its own page) | Matches SPEC; read the `X-Discogs-Ratelimit-*` headers instead of hard-coding |

The [monthly data dumps][discogs-dumps] of releases, artists, labels and masters are "made available
under the CC0 No Rights Reserved license". A CC0 copy we download is ours to keep and refresh on our
own schedule, which the API copy is not.

**Recommendations**

1. **Catalog (#32):** seed and refresh artists, albums, pressings and genres from the monthly CC0
   dumps. Use the API only for gaps (a release newer than the last dump), and refresh or drop those
   rows within 6 hours, or replace them from the next dump.
2. **Shop stock (#90):** treat Discogs inventory as restricted, 6-hour data. Either sync each mapped
   shop about every 4 hours, and hide a Discogs-sourced listing once its sync is older than 6 hours.
   The 2-hour margin covers a slow or failed run (40 shops is well within 60 calls/min unless a shop
   has many thousands of listings).
   User reports and manual stock aren't Discogs content, so the 7-day "May be out of date" rule can
   stay for those.
3. **Images:** show cover images from the URL Discogs returns, without storing the files; don't
   re-host them. Fall back to a placeholder.
4. **Notices:** the app-wide notice is in the footer of every screen (since 2026-10-29), and goes in the terms (#85) too and "Data provided by Discogs"
   with a followed link wherever Discogs data appears.
5. **Business model:** Binhopper stays free for users; no paid tiers (decided 2026-10-27, see
   section 5). A paid tier would need Discogs' written permission first.
6. **Ask Discogs:** email Discogs API support to confirm the 6-hour rule applies to shop inventory
   shown inside a third-party app, and whether a longer window is possible.

**Price suggestions (#55, 2026-12-28).** What a copy might sell for comes from Discogs' price
suggestions, which are restricted "Marketplace Data" like shop inventory. So Binhopper shows one only
to the copy's owner, asks for it when the page opens, never saves or logs it, asks again before it's
six hours old, credits and links Discogs beside it, and doesn't charge for it. Ads, affiliate links or
a paid tier would need another look at the terms, and possibly Discogs' written permission, first.
This is our reading of the terms, not legal advice. **Off since 2026-12-28:** Discogs only gives suggestions to
accounts set up to sell, so v1.2 ships with estimates switched off (`docs/DEPLOY.md`).

## 2. Places provider: Google Places vs alternatives

| | Google Places API (New) | Foursquare Places API | OpenStreetMap (Overpass/extract) | Foursquare Open Source Places |
| --- | --- | --- | --- | --- |
| Price | Per-SKU free caps, then per 1,000: Text/Nearby Search Pro $32 (5,000 free/mo), Place Details Essentials $5 (10,000 free), Pro $17 (5,000 free) ([pricing][google-pricing]) | Pro endpoints: 0–500 calls free, then $15 CPM to 100k; up to 10,000 free sandbox calls; Premium (photos, tips) $18.75 CPM ([pricing][fsq-pricing]) | Free | Free download (registration and token) |
| Storing results | Only latitude/longitude, for up to 30 days, then delete (§14.3) ([terms][google-terms]) | Not confirmed: the retention rules sit in a separately linked Places API agreement that I couldn't retrieve ([developer terms][fsq-terms]) | Allowed | Allowed |
| Which map | Usable without a map, but **not with a non-Google map** (§14.2); the Places UI Kit is the exception (§15.1) | Not stated in what I could read | Any | Any |
| License / credit | Google attribution | Per agreement | ODbL: credit OpenStreetMap; share-alike applies if you distribute a database built from it ([copyright][osm-copyright]) | Apache 2.0, keep the license and notice ([docs][fsq-os]) |
| Data quality | Best hours, phone and status | Good | Varies by city; shops often listed, hours patchy | Good coverage, refreshed periodically |

SPEC.md plans a Mapbox GL or Leaflet map and a permanent `stores` table. Google Places' terms rule
out both: its content can't go on a non-Google map, and coordinates can only be kept for 30 days.

**Recommendation:** for v1's 20–40 shops (#47), don't use a live places API. Build the shop list
once from OpenStreetMap and Foursquare Open Source Places, check each shop by hand (phone, hours,
website, Discogs seller name), and store it as `source = "manual"`. Credit OpenStreetMap where its
data is shown. Revisit a paid API (Foursquare first, after confirming its retention terms) only if
keeping hours current by hand becomes a burden. If you'd rather keep a Google map, Google Places
becomes viable but adds 30-day re-fetching and per-call costs.

## 3. Name: domain and trademark

**Decision (2026-10-24): deferred.** Run staging and production on the default Vercel and Railway
addresses (`*.vercel.app`, `*.up.railway.app`) and sort out a custom domain and the trademark
search before the public launch. The findings below are kept for then.

**Domains** (checked through each registry's RDAP service, 2026-10-24):

| Domain | Status |
| --- | --- |
| binhopper.com | **Registered** since 2025-04-03 (expires 2027-04-03); serves an empty page |
| binhopper.app | Not registered (Google Registry) |
| binhopper.net | Not registered (Verisign) |
| getbinhopper.com, binhopperapp.com | Not registered |
| binhopper.io, .co, .fm | No RDAP answer; check at a registrar |

If binhopper.com isn't yours: register `binhopper.app` (HTTPS-only by default, fits a web app) and
`getbinhopper.com`, or make an offer for `.com` through a broker.

**USPTO search (do this before launch):** use the free [Trademark Search system][uspto-search]
([how-to][uspto-howto]):

1. Open tmsearch.uspto.gov and switch to **expert mode**.
2. Exact search: `CM:binhopper`, then variants: `CM:/.*bin ?hop.*/` and sound-alikes such as
   "binhop", "bin hopper", "crate hopper".
3. Filter to **live** marks. Look closely at classes 9 (software and apps), 35 (retail and
   marketplace services) and 42 (software as a service). Related goods can conflict even in other
   classes.
4. Save the results. If anything close shows up, talk to a trademark attorney before launch.

## 4. Where the app works, and where shop coverage starts

**Decision (2026-10-24): available US-wide; shop coverage starts in one area and expands.**

- Anyone in the US can sign up. Search, album pages, wishlist, collection and Discogs import don't
  depend on location.
- Nearby stock works for any US ZIP (all ZIPs are loaded). Where shops are mapped, it shows them;
  elsewhere it shows the nearest mapped copy ("Nearest copy is X mi away").
- The hand-mapping work (#47: 20–40 shops, checked in person where possible) starts in one area,
  then expands region by region, starting with shops that sell on Discogs, since their stock syncs
  on its own.

Why not map the whole country at once: each shop has to be found and checked by hand; stock only
flows in automatically for shops that sell on Discogs; refreshing hundreds of shops' inventories
every 6 hours strains Discogs' 60-requests-per-minute limit; and an app that's empty where a new
user lives makes a poor first impression.

**Starting area: decided (2026-10-24), Connecticut.** Central ZIP **06037** (Berlin), about 2 mi from
the middle of all 289 Connecticut ZIP areas; every Connecticut ZIP is within about 56 mi of it. New York City is
the next region. The comparison that led here:

| | Connecticut | Chicago | New York City |
| --- | --- | --- | --- |
| Shops | Fewer, spread across towns; 20–40 covers most of the state | Big, dense scene; 20–40 covers part of it | Biggest scene; 20–40 is a small slice |
| Checking shops in person | Easiest if it's home | Hard from a distance | Doable on trips |
| Beta testers | People you know | Recruited remotely | Large pool of strangers |
| Exercises the radius feature | Well: 25–50 mi searches matter in suburbs | Mostly 10 mi | Mostly 10 mi |
| Sample data | Needs replacing | Needs replacing | Already matches the mockups |

Connecticut won on shops you can visit, testers you know and real suburban distances; New York is
next door for the second region; Chicago comes later, once adding a region is routine.

## 5. Hosting: API proxy, cost and pre-launch mode

**Decision (2026-10-25): API proxied through Vercel (Option A); custom domain (Option B) decided
before launch.** The app (`*.vercel.app`) and the API (`*.up.railway.app`) are different sites.
Safari and other browsers block cross-site cookies, so sign-in sessions (#38) would fail if the
browser called Railway directly. Vercel Routing Middleware (`frontend/proxy.ts`) forwards every
`/api` request from the app's own origin to that environment's Railway API (`API_ORIGIN`). That
keeps cookies first-party at no cost. Option B, putting the app and API on one custom domain
(e.g. `binhopper.com` and `api.binhopper.com`), would also work, but it is decided before launch
together with the domain and trademark checks (section 3). Implemented in #117; setup is in
[DEPLOY.md](../DEPLOY.md).

**Decision (2026-12-14): soft launch on the provider addresses.** v1 went live on
`binhopper.vercel.app` (#119, #199). The owner decided against a custom domain (Option B not taken)
and against Railway Pro: production stays on Hobby without automated backups, and manual dumps
cover data loads. Until a domain exists, email sign-up only reaches the Resend account owner and
Google sign-in stays in Testing mode with listed test users. Follow-ups: #215.

**Decision (2026-10-27): Binhopper stays free for users; no paid tiers.**

**Decision (2026-10-27): pre-launch hosting mode until v1 ships.** Keep hosting costs near zero
while the MVP is unfinished:

- **Railway:** create only the `staging` environment (watching the `staging` branch); there is no
  production environment until launch. Add MySQL and the API only when ready to test, keep the
  worker off except when testing the Discogs sync, enable app sleeping (serverless) on the API, and
  set a usage limit in billing settings first.
- **Vercel:** the production branch stays `main`, but an Ignored Build Step holds back production
  builds so only the `staging` branch builds. `API_ORIGIN` is set for Preview scoped to `staging`
  only; Production stays unset until launch.
- **GitHub:** `API_URL`/`APP_URL` are set on the `staging` environment only. The deploy check
  skips with a notice where they are unset.
- Don't promote `staging` → `main` until v1 is done. DEPLOY.md has the "Going live" checklist.

## SPEC.md changes

All applied in this PR (approved 2026-10-24): the Overview coverage principle; Open decisions ›
Coverage, Name, Places provider and Discogs terms; Data sources › Refresh rules (inventory at least
every 6 hours, target about 4, hidden after 6; catalog from the CC0 dumps); the places row's wording;
and Next steps 2 and 6.

## Sources

All accessed 2026-10-24.

- [Discogs API Terms of Use][discogs-tou] (last updated May 27, 2025; read through the Internet
  Archive copy of 2026-05-30, because discogs.com blocks automated requests)
- [Discogs monthly data dumps (CC0)][discogs-dumps]
- [Discogs API rate limiting, as reproduced in an OpenAPI copy of the official docs][discogs-ratelimit]
- [Google Maps Platform pricing][google-pricing]
- [Google Maps Platform Service Specific Terms, §14 Places API][google-terms]
- [Foursquare pricing][fsq-pricing]
- [Foursquare Developer Master Terms of Service][fsq-terms]
- [Foursquare Open Source Places][fsq-os]
- [OpenStreetMap copyright and license][osm-copyright]
- [USPTO Trademark Search][uspto-search] and [Federal trademark searching][uspto-howto]
- Domain status: RDAP lookups through [rdap.org](https://rdap.org), answered by Verisign (.com,
  .net) and Google Registry (.app)

[discogs-tou]: https://web.archive.org/web/20260530143749/https://support.discogs.com/hc/en-us/articles/360009334593-API-Terms-of-Use
[discogs-dumps]: https://data.discogs.com/
[discogs-ratelimit]: https://repo.rock-n-code.com/rock-n-code/discogs-service/blame/tag/v0.6.0/Sources/DiscogsService/openapi.yaml
[google-pricing]: https://developers.google.com/maps/billing-and-pricing/pricing
[google-terms]: https://cloud.google.com/maps-platform/terms/maps-service-terms
[fsq-pricing]: https://foursquare.com/pricing/
[fsq-terms]: https://foursquare.com/legal/terms/developermasterterms/
[fsq-os]: https://docs.foursquare.com/data-products/docs/fsq-places-open-source
[osm-copyright]: https://www.openstreetmap.org/copyright
[uspto-search]: https://tmsearch.uspto.gov/
[uspto-howto]: https://www.uspto.gov/trademarks/search/federal-trademark-searching
