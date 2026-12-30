# Binhopper

Find vinyl records in shops near you. Search for an album, set your ZIP and a
10/25/50/100-mile radius, and see which local shops have it. Then keep a wishlist and
track your collection.

**Live:** [binhopper.vercel.app](https://binhopper.vercel.app) ·
**Versions:** [Releases](https://github.com/garrib10/binhopper/releases)

**Stack:** React + TypeScript (Vite) · Python + FastAPI · MySQL 8 · pytest, Vitest, Playwright

## What it does

- **Search** by album, artist, genre and year, or scan a barcode with your phone's camera
- **Nearby stock:** shops within your radius on a map and in a list, with price, condition and
  how fresh the information is
- **Wishlist** with price and stock alerts, an inbox, and a crate-digging route around the shops
  that have your records
- **Collection:** your own copies with pressing, condition and what you paid, as a grid or a list
- **Shops:** profiles, following, new arrivals, and holds
- **Record Store Day:** the releases, the shops taking part, your list and a route for the day
- **Discogs import** of an existing collection and wantlist
- **Your account:** private by default, with a download of all your data, and light and dark mode

Some of this needs a service to be switched on; see [Status](#status).

## What's here

| Folder | Contents |
| --- | --- |
| `frontend/` | React app, and its component, browser, screenshot and system tests |
| `backend/` | FastAPI app, background worker, database migrations, import and seed scripts, tests |
| `design/` | Mockups for every screen (mobile, desktop, dark mode) and how to read them |
| `docs/` | [`SPEC.md`](docs/SPEC.md) (features, data model, API, acceptance criteria), [`TESTING.md`](docs/TESTING.md), [`DEPLOY.md`](docs/DEPLOY.md), [`BRANCHING.md`](docs/BRANCHING.md), [`CATALOG.md`](docs/CATALOG.md), [`DROP_DAY.md`](docs/DROP_DAY.md) (Record Store Day data) |
| `data/` | Connecticut record shops: the candidates, which ones are verified, and the sources |
| `perf/` | Speed tests (k6) |

## Catalog

See [catalog import and worker setup](docs/CATALOG.md) for the offline CC0 sample, monthly
dump imports, API freshness rules and the separate Railway worker service.

## Hosting

See [the deployment guide](docs/DEPLOY.md) for Railway/Vercel setup, environment variables,
first deployment, monitoring setup and rollback.

## Getting started

You need Python 3.12 or newer (check with `python3 --version`), Node 24+, and Docker (for MySQL).

```bash
# 1. Database
docker compose up -d

# 2. Backend
cd backend
python3 -m venv .venv && source .venv/bin/activate   # Windows: py -m venv .venv, then .venv\Scripts\activate
pip install -e ".[dev]"
cp .env.example .env
alembic upgrade head
python -m scripts.seed_sample            # made-up shops and stock around ZIP 10011
python -m scripts.seed_drop_day          # optional: a made-up Record Store Day, 12 days away
uvicorn app.main:app --reload
```

**ZIP codes.** The sample data only knows ZIP 10011. To search from any US ZIP, load the
US Census Bureau's ZIP center points (ZCTA Gazetteer, public domain, about 34,000 rows).
Download and unzip the file yourself; the loader never goes online. Re-running it updates
rows in place.

```bash
# from backend/
curl -O https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2026_Gazetteer/2026_Gaz_zcta_national.zip
unzip 2026_Gaz_zcta_national.zip
python -m scripts.load_zip_codes 2026_Gaz_zcta_national.txt
```

The Census file covers ZIPs with street addresses. PO-box-only ZIPs (for example 06011) are
not in it and show "We don't have that ZIP yet."

Open http://localhost:8000/docs to try the API, e.g. `GET /api/albums/1/stock?zip=10011&radius=25`.

```bash
# 3. Frontend (new terminal)
cd frontend
npm install
npm run dev
```

Open http://localhost:5173.

**Install as an app.** Binhopper is installable (#91): on an iPhone, open it in Safari →
Share → Add to Home Screen; on Android, Chrome → ⋮ → Install app. It opens full screen
with its own icon. Installing needs https, so try it on staging, not on a phone pointed
at your laptop. The icons come from `frontend/public/icons/*.svg`; after changing one,
run `node scripts/make-icons.mjs` in `frontend/` to redraw the PNGs.

**Signing in locally.** Create an account at http://localhost:5173/create-account. Locally no
email is sent (`EMAIL_BACKEND=log`): the confirmation or reset email, with its link, is printed
in the `uvicorn` terminal between `--- Email to …` lines. Open that link in the browser. Google
sign-in shows only if you add Google keys to `backend/.env` (see docs/DEPLOY.md › Sign-in).

## Tests

```bash
cd backend && pytest                    # unit + API tests (in-memory SQLite)
```

To run the same backend tests against MySQL, as CI's `integration` job does, create a separate
test database once (the tests roll back every change, but they can't share the dev database):

```bash
docker exec binhopper-mysql-1 mysql -uroot -pbinhopper-root \
  -e "CREATE DATABASE IF NOT EXISTS binhopper_test; GRANT ALL ON binhopper_test.* TO 'binhopper'@'%';"
cd backend
export TEST_DATABASE_URL=mysql+pymysql://binhopper:binhopper@127.0.0.1:3306/binhopper_test
DATABASE_URL=$TEST_DATABASE_URL alembic upgrade head
pytest
unset TEST_DATABASE_URL                 # back to SQLite
```

```bash
cd frontend && npm test                 # component tests
cd frontend && npx playwright install chromium && npm run e2e   # browser tests, phone + desktop
```

System tests run the built frontend against the real API and a seeded MySQL, with nothing
mocked (CI's `system` job). Set up their database once, then run them from `frontend/`:

```bash
docker exec binhopper-mysql-1 mysql -uroot -pbinhopper-root \
  -e "CREATE DATABASE IF NOT EXISTS binhopper_system; GRANT ALL ON binhopper_system.* TO 'binhopper'@'%';"
export DATABASE_URL=mysql+pymysql://binhopper:binhopper@127.0.0.1:3306/binhopper_system
cd backend
alembic upgrade head
python -m scripts.seed_sample
python -m scripts.seed_drop_day
python -m scripts.load_zip_codes tests/fixtures/gazetteer_zcta_sample.txt
cd ../frontend
PYTHON=../backend/.venv/bin/python npm run e2e:system   # starts the API on :8010 and preview on :4173
unset DATABASE_URL
```

Two more, when you need them:

```bash
cd frontend
npm run visual:docker                   # compares screenshots, light and dark (needs Docker)
npx playwright install webkit firefox && npm run e2e:all   # browser tests in Safari's engine and Firefox too
```

Tests reference the acceptance criteria in `docs/SPEC.md` by id (AC-01, AC-02, …).
[docs/TESTING.md](docs/TESTING.md) explains what each test level owns, the test data, mocking
rules, CI gates and the release checklist.

## Branches and releases

Work flows **develop → staging → main**. Feature branches merge into `develop`; releases are
promoted with the Promote workflow. Details in [`docs/BRANCHING.md`](docs/BRANCHING.md).

## Status

Binhopper is live as a soft launch. v1.3 is the last planned version; after it, the work is
bug fixes and feedback. What each version added is under
[Releases](https://github.com/garrib10/binhopper/releases).

What to know about the live site:

- **Shops:** the verified shops are in Connecticut. ZIP codes work across the US.
- **Catalog:** a small sample of real releases, until a bigger Discogs import.
- **Stock from Discogs sellers, the Discogs import and Google sign-in** are built, but each needs
  a service or a key switched on first. The steps are in
  [DEPLOY.md](docs/DEPLOY.md#after-the-soft-launch-215).

Everything `seed_sample` adds on your own machine is made up.
