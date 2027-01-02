# Deploying Binhopper

Hosting: **Vercel Hobby** for the React app; **Railway Hobby** for FastAPI and MySQL.
Use provider domains for v1. Source flow is [develop → staging → main](BRANCHING.md).
Dashboard setup below is manual (#78, #80); committing configuration does not create services.
Never put database credentials or API keys in Git or a `VITE_` variable.

Decisions ([launch.md](decisions/launch.md#5-hosting-api-proxy-cost-and-pre-launch-mode)):

- **API proxied through Vercel (Option A), chosen 2026-10-25. No custom domain (Option B not
  taken, 2026-12-14):** production runs on `binhopper.vercel.app`. The browser only talks to the app's own origin. `frontend/proxy.ts` (Vercel
  Routing Middleware, registered in `frontend/vercel.json` for `/api/:path*`) forwards each `/api`
  request to that environment's Railway API, so sign-in cookies (#38) stay first-party. The
  frontend always calls plain `/api`: Vite proxies it locally, and Vercel proxies it when deployed.
- **Binhopper stays free for users; no paid tiers.**

## 0. Hosting mode

**Live since 2026-12-14 (v1 soft launch, #214; sign-off #199).** Production is the Vercel
project's production domain `https://binhopper.vercel.app` and a Railway `production` environment
with services `binhopper` (the API, `binhopper-production.up.railway.app`) and `MySQL-production`.
Owner decisions for the soft launch: production sleeps like staging; Railway stays on **Hobby**, so
there are **no automated volume backups** (they need Pro; take a manual dump, see
[Manual database backup](#manual-database-backup)); **no custom domain**, so email sign-up only reaches
the Resend account owner and Google sign-in stays in Testing mode (listed test users). The `worker`
and the Discogs import stay off in production until stock should sync (#215).

The pre-launch mode below (decided 2026-10-27) kept costs near zero until v1 shipped. It is kept as
the record of how staging is set up; its Ignored Build Step was removed at launch.

- **Railway:** first set a **usage limit** in the workspace's billing settings. Then create
  **only** the `staging` environment, watching the `staging` branch. Don't create a production
  environment until launch. Add MySQL and the `api` service only when you're ready to test.
  Enable **app sleeping (serverless)** on the API. Keep the `worker` service off, except while
  testing the Discogs sync. A sleeping MySQL refuses the first connection while it wakes, so
  migrations retry for up to 2 minutes (`connect_with_retry` in `app/db.py`), and API requests
  wait up to 20 seconds for it (`wait_for_server_on_connect`, #132). The logs show
  "Database not ready … retrying" meanwhile; the first request after idle is just slower.
- **Vercel:** Production Branch stays `main`, but hold back production builds under
  Settings → **Build and Deployment** → **Ignored Build Step** (moved from Settings → Git), so that
  only the `staging` branch builds:

  ```bash
  if [ "$VERCEL_GIT_COMMIT_REF" = "staging" ]; then exit 1; else exit 0; fi
  ```

  Exit 1 means build; exit 0 means skip. This also skips other preview branches. Skipped builds
  show as Canceled and still count toward build quotas. Remove the command at launch. Set `API_ORIGIN` for **Preview → branch `staging`** to the Railway staging
  URL. Leave Production unset until launch. Keep **Deployment Protection** on, so staging stays
  private, and create a **Protection Bypass for Automation** secret for the CI checks (§2 step 5).
- **GitHub:** set `API_URL` / `APP_URL` (variables) and `VERCEL_AUTOMATION_BYPASS_SECRET` (secret) on
  the `staging` environment only. The Deploy workflow
  skips its check with a notice where these are unset, as on production before launch.
- **Don't promote `staging` → `main` until v1 is done.** Then follow
  [Going live](#going-live-v1-launch).

## 1. Railway dashboard (#78)

**The Railway dashboard is the source of truth** for service settings (decided 2026-10-27, #121).
Railway deprecated Config as Code (`railway.json`, unread after 2026-12-01), and its replacement,
Infrastructure as Code (`.railway/railway.ts`), doesn't yet document watch paths, app sleeping,
Wait for CI or restart policy, and deletes resources the file omits. Revisit it when production
is set up (#119). Until then, enter the settings below by hand and keep this table current.

1. Create the Binhopper project on Hobby with a persistent `staging` environment. At launch, add
   `production` (pre-launch: staging only, section 0). Each environment must have its **own**
   MySQL service named `MySQL`, persistent volume, and credentials. Do not point both APIs at one database.
   No public TCP proxy on MySQL.
2. In each environment add an `api` service connected to `garrib10/binhopper`, and accept the
   GitHub app permissions. Enter these settings (Settings tab):

   | Setting | `api`, staging | `api`, production |
   | --- | --- | --- |
   | Source repo / branch | `garrib10/binhopper`, `staging` | `garrib10/binhopper`, `main` |
   | Root Directory | `/backend` | `/backend` |
   | **Wait for CI** | on | on |
   | Railway Config File | **empty** | **empty** |
   | Watch Paths | `/backend/**` | `/backend/**` |
   | Builder | Railpack (default), no custom build command | same |
   | Custom Start Command | `uvicorn app.main:app --host 0.0.0.0 --port $PORT` | same |
   | Pre-deploy Command | `alembic upgrade head && python -m scripts.seed_sample` | `alembic upgrade head` **only** |
   | Healthcheck Path | `/api/health` | `/api/health` |
   | Restart Policy | On Failure | On Failure |
   | Serverless (app sleeping) | on | on (soft launch, #119) |
   | Public domain | generated (step 4) | generated (step 4) |

   The sample seed is fictional and safe to repeat. Production must never run sample or test seeds.
   Railpack installs packages only from **`backend/requirements.txt`** (it skips a
   `pyproject.toml` without a lock file) and takes Python from `backend/.python-version`
   (3.12, as in CI). Add new runtime dependencies to both `pyproject.toml` and
   `requirements.txt`; `tests/test_hosting.py` fails if they differ.
3. Set each API's `DATABASE_URL` to the Railway reference `${{MySQL.MYSQL_URL}}` using
   that environment's MySQL service. The backend converts the `mysql://` driver prefix
   to `mysql+pymysql://`; keep the remaining connection string intact.
4. Generate a public HTTPS domain on each API (Networking → Public Networking → Generate
   Domain). Record each origin privately, with no `/api` suffix. It becomes that environment's
   Vercel `API_ORIGIN` and GitHub `API_URL`.
5. Leave `CORS_ORIGINS` unset on Railway. Browsers reach the API through the app's own origin,
   so no cross-origin requests happen; the default only allows local Vite dev. The API takes the
   visitor's IP and `https` scheme from `X-Forwarded-For` / `X-Forwarded-Proto` set by Vercel's
   proxy (for rate limits and secure cookies). `FORWARDED_ALLOW_IPS` defaults to `*` because
   Railway's edge connects from changing private IPs; don't change it unless you know the peers.
   Set the API's **`ORIGIN_SECRET`** as described in [Origin secret](#origin-secret-only-the-vercel-proxy-reaches-the-api),
   so direct calls to the Railway URL can't fake those headers.
6. **Backups:** volume backups (manual, scheduled and restore) need **Railway Pro**; on Hobby the
   Backups tab only lists existing ones. Binhopper stays on Hobby for now (owner, 2026-12-14), so
   take a [manual database backup](#manual-database-backup) before schema changes and data loads.

**Service names are project-wide.** A service exists once per project, with an instance in each
environment, so a new production MySQL can't also be called `MySQL`. Railway adds a random suffix
(`MySQL-ISse`); rename it (production uses `MySQL-production`) and set `DATABASE_URL` with
**Add Reference** on that service, never by typing `${{MySQL…}}`, which would name staging's
service. Renaming doesn't change the private host (production's is still `mysql-isse.railway.internal`);
the reference keeps up. Pending changes (names, images, variables, proxies) only take effect after
**Apply changes / Deploy** on the canvas.

**MySQL version:** Railway's MySQL template now starts `mysql:9`, but CI and staging run MySQL 8.4.
Set the image to `mysql:8` (Settings → Source) before the database holds data. MySQL can't
downgrade a data folder ("Cannot downgrade from 90704 to 80413"), so if 9 already started, wipe
the empty volume (volume → Settings → Wipe Volume) and let 8 start fresh.

Railway supplies `PORT` and `RAILWAY_GIT_COMMIT_SHA`. Do not hardcode them. The health
response is `status` plus `commit`; it reports process health, not database readiness.
A failing migration prevents rollout before the app starts.

**Watch-pattern consequence:** with the `backend/**` watch pattern, a promotion that changes
only the frontend doesn't redeploy the API, and that's correct: its code hasn't changed. The
Deploy workflow therefore expects the API to report the **last commit on the branch that
changed `backend/`** (`git log -1 --first-parent HEAD -- backend`), which is the promotion SHA
whenever backend code changed. A promotion with backend changes must still deploy that exact
SHA, so a failed or skipped API rollout still fails the check; a frontend-only one shows a
"Frontend-only promotion" notice instead of needing a manual Railway redeploy. Redeploying an
old deployment reuses its old code/SHA and won't satisfy the check when backend code changed.

## 2. Vercel dashboard (#80)

1. Import `garrib10/binhopper` into a Hobby project owned by the repository owner.
   Root Directory: `frontend`; framework preset: Vite; install: `npm ci`;
   build: `npm run build`; output: `dist`; Node: 24.x.
2. Set Production Branch to `main` in project Git settings. The `staging` branch is a
   Preview deployment; do not make staging the production branch. Pre-launch, add the
   Ignored Build Step from section 0 (removed at launch). The production domain is listed under
   Settings → Domains (`binhopper.vercel.app`, marked Production) even before the first production
   build. After adding a variable, Vercel offers **Redeploy**: dismiss it while there's no working
   production deployment, because the next build from `main` picks the variables up.
3. Add the server-side variable `API_ORIGIN` (not a `VITE_` variable, so it never reaches the
   browser bundle) for **Preview → specific branch `staging`**, set to the staging Railway API
   origin. At launch, add it for **Production** with the production Railway API origin. Do not
   apply one API to all previews. `frontend/proxy.ts` forwards `/api/*` (method, path, query,
   body and headers including `Cookie`) to that origin and returns the API's status, headers
   (including `Set-Cookie`) and body unchanged. CDN caching of proxied responses is off
   (`x-vercel-enable-rewrite-caching: 0` in `vercel.json`). If `API_ORIGIN` is missing or isn't an
   `http(s)` URL, `/api` returns 503 `{"detail":"API not configured"}`, and the app shows
   "Can't reach Binhopper right now."
4. Get the stable **branch-specific staging URL** from the staging deployment's Domains
   (the `git-staging` alias), and, at launch, the production project URL. Copy the actual
   generated aliases; do not guess their names or use a per-commit preview URL. Put the staging
   alias in the staging `APP_URL`, and the production URL in production's.
5. Keep **Deployment Protection → Vercel Authentication** on, so the staging preview stays private.
   It covers the app and its `/api` proxy. For the automated checks, open **Protection Bypass for
   Automation** in the same settings, create a secret (e.g. "GitHub staging checks"), and store it
   as the GitHub `staging` environment **secret** `VERCEL_AUTOMATION_BYPASS_SECRET` (section 3).
   The Deploy check and the staging system tests send it as the `x-vercel-protection-bypass`
   header, **only to `APP_URL`**, never to the Railway API or any other host
   (`check_deploy.py`, `frontend/test/vercel-bypass.ts`).
   - **People:** share staging with **Share** on the deployment. On Hobby, you can have only one
     "Anyone with the link" share link per account, and it belongs to one deployment, so move it
     after each promotion. Alternatively, invite people with a Vercel account to the deployment.
   - **Rotating the secret:** regenerate it in Vercel, update the GitHub secret, then redeploy staging.
     Deleting it makes the checks fail at the protection wall until a new one is stored.
   - Production domains aren't covered by standard protection, so production needs no secret.
6. Redeploy after changing Vercel environment variables: they only apply to new deployments
   (and Vite embeds `VITE_` map variables at build time). The committed SPA rewrite serves
   `index.html` for non-file routes except `/api/*`, while existing static files keep their
   normal filesystem handling, and the proxy never runs for them. Verify a direct route reload,
   asset requests, and `<app>/api/health`.

Other preview branches don't build pre-launch. If one is built later, its `/api` returns the 503
until `API_ORIGIN` is deliberately configured for it. Local dev is unchanged: `npm run dev`
proxies `/api` to `http://127.0.0.1:8000` (vite.config.ts), and no proxy middleware runs locally.

## 3. GitHub environment variables and gates

Under Settings → Environments, create/open `staging` and `production`. Set **Variables**
(not repository secrets). Railway and Vercel also create environments such as
"Binhopper / production" for their own deployment statuses; the workflows don't read those, so
don't put variables there. Pre-launch, they were set on `staging` only:

| Setting | staging | production (at launch) |
| --- | --- | --- |
| `API_URL` | Staging Railway API origin | Production Railway API origin |
| `APP_URL` | Stable staging Vercel branch origin | Production Vercel project origin |

Vercel's `API_ORIGIN` and GitHub's `API_URL` must point to the same Railway API in each
environment. The deploy check fails if the app's `/api` proxy reports a different commit.
All origins include `https://`, no `/api`.
Staging also needs one environment **secret**, `VERCEL_AUTOMATION_BYPASS_SECRET` (§2 step 5).
Real deployment URLs and credentials belong in dashboards, not this guide.

Keep yourself as a required reviewer on GitHub's `production` environment. Restrict staging
and production environment access to the release workflows as appropriate: these workflows
run from the default branch (`develop`) via `workflow_run`, while explicitly checking out
and verifying the promoted SHA. A branch policy allowing only `staging`/`main` would block them;
allow `develop` as well. Keep existing branch protection and required CI checks.

**Execution order:** push promotion → CI → Deploy → Staging system (staging only).
Deploy retains frontend build/backend import checks, then:

1. Waits up to 10 minutes for the exact promoted SHA at `API_URL/api/health`.
2. Requires the same SHA at `APP_URL/api/health`, through the Vercel proxy.
3. Requires HTTP 200 from `APP_URL/api/search?q=R`, a protected endpoint, through the proxy. A 403
   fails right away with "set the same ORIGIN_SECRET on Vercel and Railway"; `/api/health` is
   exempt from that check, so it can't catch a mismatch.
4. Requires `APP_URL` to return HTTP 200.

An old SHA fails the check. If **neither** variable is set for the environment, as on production
before launch, the check is skipped with a GitHub notice. If only one is set, it fails.
Production never runs the staging system suite.

Deploy runs after successful CI rather than on push to avoid a cycle with Railway's
Wait for CI, which waits for all check suites on the promoted commit. A `workflow_run`
workflow's own SHA/ref are from the default branch, so Deploy checks out only the fixed trusted staging/main branch and requires HEAD to match
the triggering CI SHA (a moved branch fails until its newer run) and names the run `Deploy staging@<sha>` or `Deploy main@<sha>`.
The staging workflow validates that run name and checks out the verified staging SHA.
Both workflow files must be merged into default branch `develop` before promoting.
Production reviewer approval gates verification; provider Git autodeploy itself is controlled
by the merge to `main` and provider CI gates, not by GitHub environment approval.

## 4. First deploy

1. Review and merge the independent PRs into develop in this order: #101 (#79), #102 (#81),
   #103 (#82), #104 (#67), then the deployment-guide (#83) and release-sign-off (#75) PRs.
   No PR is stacked; the workflow dependencies become available after merging in this order.
2. Complete the Railway, Vercel and GitHub settings above for **staging** (pre-launch, staging only:
   section 0). Initial provider builds may fail while configuration or source files are missing;
   finish setup and retry after promotion.
3. Create a release sign-off issue for this develop → staging promotion. Actions → Promote
   → staging opens the promotion PR. Check its CI and merge using **Create a merge commit**.
   If the workflow-created PR has no CI, close/reopen it or configure PROMOTE_TOKEN as
   described in [BRANCHING.md](BRANCHING.md).
4. Wait for staging CI, Railway migrations/sample seed, and Vercel Preview. Check both
   providers built the promotion commit. Deploy must show the same API SHA directly and through
   `APP_URL/api/health`, plus HTTP 200.
5. Wait for **Staging system**: eight read-only Playwright cases at 390 and 1440 px use
   real APP_URL/API_URL without local servers. Link the run and Deploy run in sign-off.
   Do not run local seed commands or write tests against production.
6. Manually inspect staging at 390/1440 px in light/dark mode using
   [TESTING.md](TESTING.md#manual-and-exploratory-checklist). Record unavailable future
   features as known issues; do not represent the unfinished MVP as launch complete.
7. Record go/no-go for staging. **Don't promote to `main` before v1 is done.** At launch, follow
   [Going live](#going-live-v1-launch), which ends with Promote → main.

Current nearby-stock UI uses sample album ID 1. Staging sample data supports it; production
requires a deliberately imported real catalog/store dataset before it is useful. Neither
health HTTP 200 nor a successful build proves the unfinished product is ready for launch.

For a manual staging-only rerun (from frontend, Node 24 and Playwright installed):

```bash
SYSTEM_TARGET=staging APP_URL="$STAGING_APP_URL" API_URL="$STAGING_API_URL" \
  EXPECTED_COMMIT="$STAGING_COMMIT" VERCEL_AUTOMATION_BYPASS_SECRET="$BYPASS_SECRET" \
  npm run e2e:system
```

Use actual staging origins and its promotion SHA in those local variables, and the bypass secret
from Vercel (don't paste it into shell history; read it from a password manager). No database
credentials are needed. CI uploads a Playwright report on failure; link the run in sign-off.

## Going live (v1 launch)

Done 2026-12-14 (#119, #199). Kept as the checklist for rebuilding production. Do these in order
only when the release sign-off says go:

1. **Railway:** create the `production` environment with its own `MySQL` and `api` service
   (section 1's production column: source branch `main`, Wait for CI, `DATABASE_URL` reference,
   public domain, backups).
   Production runs only `alembic upgrade head`, never sample seeds. Decide whether production keeps
   app sleeping. Add the `worker` service when shop stock should sync (Discogs worker section),
   and raise the usage limit to match.
2. **Vercel:** set `API_ORIGIN` for **Production** to the production Railway API origin. If the
   custom domain (Option B) was chosen, add it now and use it in the URLs below. Generate a new
   production **`ORIGIN_SECRET`** (never reuse staging's) and set it on Vercel Production first,
   then on the production `api` service ([Origin secret](#origin-secret-only-the-vercel-proxy-reaches-the-api)).
3. **Vercel:** remove the **Ignored Build Step** command (Settings → Git), so `main` builds production.
4. **GitHub:** set `API_URL` and `APP_URL` on the `production` environment, so the Deploy check
   runs instead of skipping.
5. **Data:** after the first production deploy has run the migrations, follow
   [Loading production data](#loading-production-data): a manual backup, then all US ZIP codes,
   the verified shops and the catalog.
6. **Promote:** use Promote → main, check CI, and merge staging → main with a merge commit.
   Approve production verification when prompted. Confirm the production API SHA directly and
   through `<app>/api/health`, frontend HTTP 200, sign-in cookies set on the app's own origin,
   no fictional sample rows, and monitoring (section 5).

## After the soft launch (#215)

The production steps held back at the soft launch, in order. Each one is set in a dashboard;
the repo only checks the result. After any of them, check from your own machine (from
`backend/`, with the virtualenv):

```bash
python -m scripts.check_production https://binhopper.vercel.app
```

It reads only public endpoints through the app's own address, like a visitor's browser, and
prints one line each for the API (with its commit), the database, Google sign-in, Google's
callback address and the Discogs import. `ok` is working, `off` is not set yet (with the
step to do), and `FAIL` is broken. Add `--expect google discogs_import` once both should be on,
so a feature that is still off fails too. Production sleeps, so the first try after a quiet
spell can time out: run it again a minute later.

**Before inviting testers**

1. **Google sign-in.** In Google Cloud → Clients → the Binhopper web client, add
   `https://binhopper.vercel.app/api/auth/google/callback` to the redirect URIs. Set
   `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (the same client as staging) on the production
   `binhopper` service ([Sign-in](#sign-in-email-and-google-38)). Add each tester under
   **Audience → Test users** (the limit is 100 while in Testing). Check: `Google sign-in: on`, and
   `Google callback: ok`.
2. **Privacy check with a second account** (AC-13). Use two browsers, or a normal and a private
   window: the owner signed in with email, and a test user signed in with Google. Give each
   account a home ZIP, one wishlist record and one collection copy, and leave You → Privacy at
   "Only me".
   - In the owner's browser, open the copy (Collection → the record) and note its address,
     `/collection/<id>`. Open that address in the test user's browser. It must say "That copy isn't in your
     collection." and show nothing of the owner's. Repeat the other way round.
   - Each account's Wishlist, Collection and You → Download all my data list only its own records.
   - v1 has no public profile page, so there is nothing more to see from outside. Sharing comes with
     the social features.

**When the app should show real stock**

3. **Worker and Discogs import together.**
   - Take a [manual backup](#manual-database-backup) first.
   - Create the production `worker` service ([Discogs worker](#discogs-catalog-and-inventory-worker-90)).
     Give it `DATABASE_URL`, `DISCOGS_TOKEN` and `DISCOGS_USER_AGENT`.
   - Generate a new `TOKEN_ENCRYPTION_KEY` for production (never staging's, and never changed later).
     Set it, with `DISCOGS_CONSUMER_KEY` and `DISCOGS_CONSUMER_SECRET`, on **both** the API and the
     worker. Add `https://binhopper.vercel.app/api/discogs/callback` as the Discogs application's
     callback, or create a separate production application.
   - Raise Railway's usage limit to cover the extra service.
   - Each shop's first sync is its starting stock, so a shop page's New arrivals stays empty until
     records first show up after that sync.
   - Check: `Discogs import: on`. Signed in, You → Import from Discogs connects. Within a few hours,
     a shop with a Discogs seller name shows stock with "Stock synced from Discogs".
4. **A bigger catalog.** After a fresh backup, load the monthly CC0 dump
   ([CATALOG.md](CATALOG.md), [Loading production data](#loading-production-data)). Without
   it, the worker skips listings for releases outside the 30-release sample.
5. **Monitoring.** Create the two uptime monitors with a 30–60 minute interval (not 3 minutes,
   because production sleeps and frequent checks keep it awake). Then create the worker heartbeat,
   put its URL in the worker's `HEARTBEAT_URL`, and send a test alert
   ([section 5](#5-better-stack-monitoring-84)).

## Origin secret: only the Vercel proxy reaches the API

Since #122, the API rejects `/api` requests (403 `{"detail":"Forbidden"}`) that don't carry the
`X-Origin-Secret` header. Vercel's `/api` proxy (`frontend/proxy.ts`) adds that header from its
`ORIGIN_SECRET` variable, replacing any value a client sent. Anyone calling the Railway URL
directly is refused, so they can't fake `X-Forwarded-For` past rate limits (#38). `/api/health`
stays open for Railway's health check and the Deploy check. With no `ORIGIN_SECRET`, as in local
dev and tests, nothing is checked.

**Set up, per environment (staging now, production at launch):**

1. Generate a value on your own machine and keep it in a password manager, never in Git:
   `openssl rand -hex 32`.
2. **Vercel first:** add `ORIGIN_SECRET` (type **Secret**) for that environment only: Preview →
   branch `staging`, or Production. Redeploy that environment. Sending the header before Railway
   checks it is harmless.
3. **Then Railway:** add `ORIGIN_SECRET` with the same value to that environment's `api`
   service, and apply. From then on, direct calls get 403.
4. Check: `curl -i <API_URL>/api/search?q=R` returns **403**, `curl -i <API_URL>/api/health`
   returns **200**, and the next Deploy run passes its proxied `/api/search?q=R` step.

Doing step 3 before step 2 makes every `/api` request through the app return 403 until Vercel
redeploys. The Deploy check reports exactly that.

**Rotating:** generate a new value. Set Railway's `ORIGIN_SECRET` to `new,old` and apply, which
accepts both. Set Vercel's to `new` and redeploy. Then set Railway's to `new` alone and apply.

## Sign-in: email and Google (#38)

The API sends verification and password-reset emails, and runs the Google sign-in exchange.
Everything lives on the Railway `api` service; Vercel and GitHub need nothing. Keys never go in
Git, in chat or in `VITE_` variables.

| Railway `api` variable | Staging | Production (at launch) |
| --- | --- | --- |
| `PUBLIC_APP_URL` | `https://binhopper-git-staging-garrib11.vercel.app` | `https://binhopper.vercel.app` |
| `EMAIL_BACKEND` | `resend` | `resend` |
| `RESEND_API_KEY` (secret) | a **Sending access** key | its own **Sending access** key |
| `EMAIL_FROM` | `Binhopper <onboarding@resend.dev>` | unset (the same default; no custom domain) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (secret) | from Google Cloud | not set yet; the same client, with `https://binhopper.vercel.app/api/auth/google/callback` added (#215) |

`PUBLIC_APP_URL` builds the links in emails and Google's redirect URI, and it's the only
`Origin` the API accepts on POSTs, so open staging at that address (not a per-deployment
`…-<hash>-garrib11.vercel.app` URL) to sign in. Without `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` the app simply hides "Continue with Google".

**Resend on staging (as of 2026-10-28):** without a verified domain, Resend's test sender
`onboarding@resend.dev` delivers **only to the email of the Resend account owner**; any other
address gets a 403, which the API logs ("Email to … failed") without changing its response. So on
staging, only the owner can finish an email sign-up or reset. The free plan allows 3,000 emails
a month and 100 a day. **Real delivery needs a custom domain** with Resend's DNS records
(SPF/DKIM) verified, then `EMAIL_FROM` on that domain: tracked in #119 with the domain decision.
Sources: [Resend 403 with resend.dev](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain),
[Resend domains](https://resend.com/docs/dashboard/domains/introduction),
[Resend pricing](https://resend.com/pricing).

**Google Cloud (one-time):**

1. [console.cloud.google.com](https://console.cloud.google.com) → new project **Binhopper**.
2. **Google Auth Platform → Branding/Audience:** External, app name Binhopper, your support email.
   Leave it in **Testing**: only the Google accounts listed under **Test users** can sign in.
   Data access scopes: `openid`, `email`, `profile`.
3. **Clients → Create client → Web application.** Authorized redirect URIs:
   - `http://localhost:5173/api/auth/google/callback` (local dev)
   - `https://binhopper-git-staging-garrib11.vercel.app/api/auth/google/callback` (staging)
4. Put the client ID and secret in Railway (above) and, if you want Google locally, in `backend/.env`.

Publishing the consent screen (so anyone can use Google sign-in) needs a homepage and a privacy
policy on a domain you own (#85, #119); until then it stays in Testing.

**Local development:** `EMAIL_BACKEND=log` (the default) prints each email with its link in the
`uvicorn` output; open the link in the browser. The local system tests use `EMAIL_BACKEND=file`.

**Check after setting the variables:** open the staging app → Sign in → Create an account with
the Resend owner's address → the email arrives → the link signs you in. `curl -i <APP_URL>/api/auth/me`
(with the bypass header) returns 401 with `Cache-Control: no-store`.

## 5. Better Stack monitoring (#84)

Better Stack tells you about an outage before a user does: uptime monitors, a heartbeat
from the worker, and the API's and worker's warnings and errors. Its tokens live only in
Better Stack and in Railway variables, never in the repo or the frontend.

### Alerts first

Better Stack → Uptime: under "How should we escalate incidents?", **Notify the primary
responder** by e-mail (add push notifications with the Better Stack phone app). With no other
team members, "If the primary responder doesn't acknowledge" has nobody to alert. When the
monitors exist, send yourself a test alert from one of them to confirm it arrives.

### Uptime monitors

Production only; deferred at the soft launch until real users (#215), because frequent checks keep a
sleeping service awake (use 30–60 minutes there, [After the soft launch](#after-the-soft-launch-215)). Staging isn't monitored. In a monitor group named
**Binhopper**:

| Monitor | URL | Expect | Interval |
| --- | --- | --- | --- |
| Binhopper app | `<APP_URL>/` | 200 | 3 min |
| Binhopper API | `<API_URL>/api/health/db` | 200 | 3 min |

`/api/health/db` returns 503 when MySQL doesn't answer, and like `/api/health` it's exempt
from the origin secret. Turn on SSL/TLS verification and "Alert on SSL expiry" for each.

### Worker heartbeat

Only while the production `worker` service runs (a heartbeat for a stopped worker alerts
constantly). Uptime → **Heartbeats** → create "Binhopper worker": period **5 minutes** (the worker's pass interval), grace **10 minutes**. Copy its
URL into the `worker` service's variables as `HEARTBEAT_URL`. Each pass then checks in;
a failed pass reports `/fail` and alerts at once, and a stopped worker alerts after the grace
period. Pause the heartbeat when you turn the worker off.

### Logs and errors

Optional. Telemetry → **Sources** → Connect source → **HTTP** ("Binhopper"). Copy the source's **ingesting host** and **source token** into the
`api` and `worker` services' variables:

```
LOGS_INGEST_URL=https://<ingesting host>
LOGS_SOURCE_TOKEN=<source token>
```

Both must be set, or nothing ships. What ships: WARNING and above from the app and
uvicorn's error logger, with tracebacks (for example "Exception in ASGI application" on a
500). Access logs don't ship, so no visitor IPs or paths leave Railway. Records post from a
background thread, so a Better Stack outage never slows requests. Set the source's retention
to the shortest your plan allows. To be alerted on errors, add a Telemetry alert on
`level = "error"` for the source.

**Check:** after a redeploy, Railway's api logs show nothing about Better Stack, and the
source's Live tail shows the next warning (the worker logs one per failed catalog job).

## 6. Rollback

**Frontend:** in Vercel Deployments select the known-good production deployment and use
Instant Rollback where available, or redeploy that known-good commit to production using
its original production settings. Verify its `API_ORIGIN`, `<app>/api/health`, direct route reload,
light/dark UI and assets. For staging, restore the stable staging branch alias to a known-good preview
using available deployment controls; ensure it still uses the staging API. A provider
rollback changes serving state, not Git; follow with a reviewed correction through the
normal branch flow so the next autodeploy does not undo the recovery.

**API:** in the correct Railway environment → api → Deployments, open a previous successful
compatible deployment's menu → Rollback. Check the restored custom variables as well as
its image, database reference and health commit. Rollback is limited by provider
retention. It does not roll back MySQL. The normal deploy verifier should fail if you rerun
it expecting a newer SHA while deliberately serving the older rollback SHA; record that
recovery SHA rather than weakening the gate.

**Database/migrations:** stop promotions and pause API writes before recovery. Prefer a
reviewed forward migration compatible with the current data. An application rollback
requires schema compatibility. Never blindly run `alembic downgrade`: review its downgrade
code, rehearse it on a staging restore and take a backup first. For data loss or an unsafe
migration, restore the appropriate MySQL volume backup (on Hobby: the latest
[manual dump](#manual-database-backup), loaded with `mysql` through a TCP proxy) into an isolated recovery service,
validate the data and Alembic revision, then deliberately switch the affected environment's
DATABASE_URL reference to the recovered service. Restoring an old backup loses later writes;
record that recovery window. Keep staging and production isolated throughout. Resume service,
verify the API/catalog and frontend, and document the incident and corrected promotion.

## Manual database backup

Railway Hobby has no automated backups, so dump the database to your own machine before schema
changes and data loads. The credential stays inside `railway run`; never print or commit it.

1. In Railway → `MySQL-production` (or staging's `MySQL`) → Settings → Networking, add a **TCP Proxy**
   on port 3306 and apply. That adds `MYSQL_PUBLIC_URL` to the service's variables.
2. From `backend/`, with the MySQL client tools installed:

   ```bash
   mkdir -p ~/Binhopper-backups && chmod 700 ~/Binhopper-backups
   railway run --no-local -e production -s MySQL-production python3 -I -c '
   import os, subprocess, sys
   from urllib.parse import urlparse, unquote
   u = urlparse(os.environ["MYSQL_PUBLIC_URL"])
   env = dict(os.environ, MYSQL_PWD=unquote(u.password))
   with open(sys.argv[1], "w") as out:
       subprocess.run(["mysqldump", "-h", u.hostname, "-P", str(u.port), "-u", unquote(u.username),
                       "--single-transaction", "--routines", "--no-tablespaces", "--set-gtid-purged=OFF",
                       u.path.lstrip("/")], env=env, stdout=out, check=True)
   ' ~/Binhopper-backups/production-$(date +%Y%m%d-%H%M).sql
   chmod 600 ~/Binhopper-backups/*.sql
   ```

3. Check the file ends with `-- Dump completed`, then remove the TCP proxy (step 1) and apply.
   Removing it restarts MySQL; a request in that moment can fail once with "Can't connect … timed out".

## Loading production data

With the TCP proxy on (above) and a fresh backup taken, run each loader locally from `backend/`
on a checkout of the deployed `main` commit, with the backend virtualenv. Each command passes the
public URL in-process, as in [VERIFY.md](shops/VERIFY.md#staging-and-production-railway):

```bash
run() { railway run --no-local -e production -s MySQL-production .venv/bin/python -c 'import os,runpy,sys; os.environ["DATABASE_URL"]=os.environ["MYSQL_PUBLIC_URL"]; sys.argv=sys.argv[1:]; runpy.run_module("scripts."+sys.argv[0],run_name="__main__")' "$@"; }
run load_zip_codes /path/to/2026_Gaz_zcta_national.txt   # all US ZIPs (README.md); safe to re-run
run load_shops ../data/shops/connecticut.csv              # verified shops only
run import_discogs_dump --sample                         # the 30-release CC0 sample; or --path for the monthly dumps
# About 450 well-known albums from the monthly dumps (CATALOG.md, #344); safe to re-run
run import_discogs_dump --path /path/to/monthly-dumps --albums ../data/catalog/well-known-albums.csv \
  --lps-only --no-bootlegs --countries "US, Canada, UK, Europe"
# Then their Apple Music links, once (#351)
run find_apple_music
```

Record Store Day is loaded once a year the same way: [DROP_DAY.md](DROP_DAY.md).

Never run `seed_sample`, `seed_drop_day` or `seed_test_data` against production. At the soft launch (2026-12-14) this
loaded 33,791 ZIPs, 25 shops and the 30-release sample catalog, with no stock until the worker runs.
Remove the TCP proxy afterwards.

## Provider references

- [Railway service settings](https://docs.railway.com/guides/services); Config as Code is
  [deprecated](https://docs.railway.com/config-as-code) and [Infrastructure as Code](https://docs.railway.com/infrastructure-as-code)
  is deferred (#121)
- [Railway Wait for CI](https://docs.railway.com/deployments/github-autodeploys)
- [Railway rollback and redeploy](https://docs.railway.com/deployments/deployment-actions)
- [Vercel Vite SPA configuration](https://vercel.com/docs/frameworks/frontend/vite)
- [Vercel Routing Middleware](https://vercel.com/docs/routing-middleware) and its
  [JS reference](https://vercel.com/docs/routing-middleware/js-reference) (`proxy` property, `rewrite()`)
- [Vercel rewrites to external origins](https://vercel.com/docs/routing/rewrites#rewrites-to-external-origins)
  (forwarded headers, CDN caching)
- [Railway usage limits (cost control)](https://docs.railway.com/pricing/cost-control) and
  [app sleeping (serverless)](https://docs.railway.com/deployments/serverless)
- [Vercel Ignored Build Step](https://vercel.com/docs/project-configuration/project-settings#ignored-build-step)
- [Vercel environment variables](https://vercel.com/docs/environment-variables)
- [Vercel deployment protection](https://vercel.com/docs/deployment-protection)
- [Vercel Protection Bypass for Automation](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation)
  and [Shareable Links](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/sharable-links)
- [GitHub workflow_run semantics](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run)
- [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)
- [Better Stack HTTP monitors](https://betterstack.com/docs/uptime/uptime-monitor/),
  [heartbeats](https://betterstack.com/docs/uptime/cron-and-heartbeat-monitor/) and
  [HTTP log sources](https://betterstack.com/docs/logs/http-rest-api/)

## Nearby map tiles (#36)

Leaflet shows ZIP-center coordinates and shop locations only; it never asks for
browser geolocation. `npm run dev` defaults to OSM's standard HTTPS tiles with
visible OpenStreetMap credit. Use ordinary browser caching, preserve Referer,
and never prefetch or bulk-download tiles; see the
[OSM tile policy](https://operations.osmfoundation.org/policies/tiles/).
The built app **has no production default tile service**: without both variables
below it shows a map-unavailable message and keeps the usable shop list.

**Provider: Geoapify, Free plan** (#259; the owner holds the account). Terms checked 2026-12-28:

| | |
| --- | --- |
| Limit | [3,000 credits a day](https://www.geoapify.com/pricing/), shared by all free projects in the account. A tile is [0.25 credit](https://www.geoapify.com/pricing-details/), so up to 12,000 tiles a day |
| Cost and use | No credit card; commercial use allowed |
| Over the limit | Geoapify's pages differ: "soft" limits with a request to upgrade, or refused requests (HTTP 429). If tiles are refused, the shop list still works |
| Credit | Geoapify, OpenMapTiles and OpenStreetMap, [all linked](https://apidocs.geoapify.com/docs/maps/map-tiles/) |

Set both in Vercel for Production and for Preview → `staging`, **before** the build that should show the map:

- `VITE_MAP_TILE_URL`: `https://maps.geoapify.com/v1/tile/osm-bright/{z}/{x}/{y}.png?apiKey=<key>`
- `VITE_MAP_ATTRIBUTION`, exactly:

  ```html
  Powered by <a href="https://www.geoapify.com/">Geoapify</a> · <a href="https://openmaptiles.org/">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
  ```

  Only text and HTTPS links are kept, so an `http://` link would lose its link.

Restrict the key in [Geoapify › My projects](https://myprojects.geoapify.com/) › the project › **API keys** ›
**Allowed HTTP referrers**. Entries are regular expressions. "Allowed origins" doesn't fit: browsers don't
send an `Origin` header for map images.

```
^https://binhopper\.vercel\.app(/.*)?$
^https://binhopper-git-staging-garrib11\.vercel\.app(/.*)?$
```

Then check that the key works for the app and nowhere else. Paste this, then paste the key and press Enter
(it isn't shown or saved):

```bash
read -rs KEY
check() { curl -s -o /dev/null -w "%{http_code} $1 (want $2)\n" -e "$1" \
  "https://maps.geoapify.com/v1/tile/osm-bright/16/$((12000 + RANDOM % 4000))/$((24000 + RANDOM % 1500)).png?apiKey=$KEY"; }
check https://example.com/ "401 or 403"
check https://binhopper.vercel.app/ 200
check https://binhopper-git-staging-garrib11.vercel.app/ 200
unset KEY
```

It asks for random, out-of-the-way tiles on purpose. Geoapify serves tiles it has already cached to anyone,
even without a key (seen 2026-12-28), so a popular tile answers 200 whatever the restriction is.

Changing provider means changing both variables, this section and the Privacy Policy
(`PrivacyPage.tsx` › Who helps run Binhopper). [Stadia Maps](https://stadiamaps.com/pricing) was the
alternative; its free plan excludes commercial use (checked 2026-10-25). Use a raster XYZ URL, not a
vector style JSON URL.

The key is public (it's in every tile's address), so the restriction is what protects it. Never place
DISCOGS_TOKEN or another private service credential in a VITE_ variable.
Set quota alerts and keep a hard usage cap if available. Panning and zooming use
more tiles, so tile quota is not the same as map views. A provider outage leaves
the shop list available.

Automated browser tests set an artificial tiles.binhopper.test template and
intercept it with an SVG tile fixture. Both e2e and e2e-system share an automatic
fixture blocking live Discogs/OSM/tile-provider requests; app API/MySQL calls stay
real in system tests. Remote staging tests also block those external hosts.

Online sellers are **search links**, never live stock/prices. The optional
backend `ARTIST_STORE_URLS` is a JSON object mapping internal artist IDs to
manually verified HTTPS official-store URLs, e.g. `{"123":"https://artist.example/shop"}`
(example only). An artist without a verified configured URL has no official-shop
link. This avoids guessing ownership or adding an unnecessary schema migration.

## Discogs catalog and inventory worker (#90)

From `backend/`, after `alembic upgrade head`, set `DISCOGS_TOKEN` and a unique
`DISCOGS_USER_AGENT` in the backend environment, then run `python -m app.worker`.
`python -m app.worker --once` runs one due-job pass; new shops are spread across
four hours, so this does not force every shop to sync immediately. Fill each
verified shop's `stores.discogs_seller_name` from its own website's seller link.
Unknown releases are skipped until imported from the CC0 dumps. Non-USD listings
are skipped because v1 displays USD; there is no implicit currency conversion.

In **each** Railway environment create a separate `worker` service from the same
repository and branch as its API, entered in the dashboard like the API (section 1):
Root Directory `/backend`, Railway Config File empty, Watch Paths `/backend/**`,
**Wait for CI** on, Custom Start Command `python -m app.worker`, **no** pre-deploy
command, **no** healthcheck path, Restart Policy On Failure, one replica, and no public
domain. Set its `DATABASE_URL` to that environment's MySQL reference, plus
`DISCOGS_TOKEN` and `DISCOGS_USER_AGENT`. Do not run the worker inside uvicorn. Deploy the API/migrations
first, then the worker. The MySQL advisory lease prevents overlapping workers and
all catalog/inventory calls share durable rolling quota reservations.

**Barcode scans (#247)** ask Discogs from the **API** service, so they need the same
`DISCOGS_TOKEN` and `DISCOGS_USER_AGENT` there too. Without the token, scans check the catalog
only. They share the worker's 60 calls a minute. Records a scan adds are hidden after six
hours unless the worker is running to refresh them; scanning again brings them back.

**Estimated value (#55) is off** on every environment, and the card isn't shown. Discogs gives price
suggestions only to accounts with their **seller settings** filled in, which means a name, address,
PayPal account and seller agreement (checked 2026-12-28: `HTTP 404`, "You must fill out your seller settings
first."). To turn it on later, the account the token belongs to needs those settings, with **US dollars**
as its currency; then set `DISCOGS_PRICE_ESTIMATES=true` on the **API**, next to the two variables
above. Check it by opening one of your copies that has a media condition. If it always says "Couldn't
get an estimate right now.", the API's logs give the reason after `Discogs price suggestion failed:`.

**Discogs import (#44).** Users connect their own Discogs accounts, so the app needs a
Discogs **application** (separate from `DISCOGS_TOKEN`, the app's own personal token):

1. On [discogs.com/settings/developers](https://www.discogs.com/settings/developers) → **Create an
   Application**: name Binhopper, callback URL `<PUBLIC_APP_URL>/api/discogs/callback` (locally
   `http://localhost:5173/api/discogs/callback`). Copy the **consumer key** and **consumer secret**.
2. Generate a token encryption key on your own machine (keep it in your password manager):
   `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`.
3. Set `DISCOGS_CONSUMER_KEY`, `DISCOGS_CONSUMER_SECRET` and `TOKEN_ENCRYPTION_KEY` on **both**
   the `api` (the OAuth handshake) and the `worker` (it reads users' collections), with the same
   values. Changing `TOKEN_ENCRYPTION_KEY` later disconnects everyone (their stored tokens can't be
   read), so set it once.

Without them the Import screen says "Discogs import isn't set up on this server yet." Imports
only progress while the worker runs.

A failed inventory page retains the previous snapshot and retries after five
minutes; API readers hide it at six hours even while the worker is down. The
worker scrubs expired marketplace values. Watch worker failure logs and last sync
times: stale content stays hidden rather than being kept on screen. Fictional
sample/test stock is explicitly manual and never triggers seller requests.
