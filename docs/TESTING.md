# Testing

Every feature ships with tests at the level its acceptance criteria name in
[SPEC.md › Acceptance criteria and test plan](SPEC.md#acceptance-criteria-and-test-plan), and
names the AC id in the test (`# AC-06` in Python, `// AC-06` in TypeScript). Outside services
are always mocked. This page says which level owns what, where test data comes from, and what
CI and a release check.

Some pieces arrive in open pull requests and are marked with their PR: MySQL integration (#94),
system tests (#95) and the test-data seed (#96).

## Test levels

| Level | Tool | Where | Owns | CI job |
| --- | --- | --- | --- | --- |
| Unit (backend) | pytest | `backend/tests/test_geo.py`, `test_freshness.py`, … | Pure rules: radius math, freshness, duplicate detection, ZIP parsing | `backend` |
| Unit (frontend) | Vitest + Testing Library | `frontend/src/**/*.test.ts(x)` | Component behavior: validation, error messages, state changes | `frontend` |
| API | pytest + FastAPI `TestClient` | `backend/tests/test_*_api.py` | Each endpoint's happy path, error codes, auth and privacy | `backend` |
| API contract | pytest (`test_api_contract.py`) | `backend/openapi.json`, `frontend/src/api-types.ts` | The frontend's response types match the API's Pydantic models; regenerate with `python -m scripts.export_openapi` (#68) | `backend` |
| Integration | the same pytest suite on MySQL 8.4 | `TEST_DATABASE_URL` set (#94) | What SQLite hides: column precision, upserts, collation; migrations apply cleanly | `integration` (#94) |
| E2E (mocked API) | Playwright, 390 px + 1440 px; Chromium in `e2e`, WebKit + Firefox in `e2e-browsers` (#72) | `frontend/e2e/` | UI flows with the API faked by `page.route`, plus axe accessibility checks; `e2e/a11y.spec.ts` sweeps every screen (axe, 44 px targets, 16 px text boxes so iPhones don't zoom (#338), keyboard walkthroughs, #74) | `e2e` |
| Visual | Playwright screenshots in the Playwright Linux image | `frontend/visual/` (#73) | Key screens in light and dark at 390 and 1440 px match committed baselines (AC-14); `npm run visual:docker` compares, `npm run visual:update` accepts a deliberate change | `visual` |
| System | Playwright, real API + seeded MySQL | `frontend/e2e-system/` (#95) | The whole stack together, nothing mocked | `system` (#95) |
| Acceptance | all of the above | the table below | AC-01 to AC-64, each at the level SPEC.md names | all |

**What a feature owes:** pytest for every API rule; a Vitest test for each piece of UI behavior;
a Playwright test at 390 px and 1440 px for each core flow; the AC id in each of those tests.
If a rule depends on MySQL behavior (precision, upserts, JSON), make sure it runs in the
integration job, which happens automatically for anything using the `session` fixture.

## Acceptance criteria map

"Tests today" lists files that name the id. Open PRs are marked; rows without tests belong to
the feature issue that will add them.

| AC | Rule (short) | SPEC level | Tests today | Owner |
| --- | --- | --- | --- | --- |
| AC-01 | Only stores in radius, closest first per tier | Unit + API | `test_nearby_stock_api.py`; `e2e-system/nearby-stock.spec.ts` (#95); `test_seed_test_data.py` (#96) | done |
| AC-02 | Store exactly on the radius is included | Unit | `test_geo.py`, `test_nearby_stock_api.py`; `test_seed_test_data.py` (#96) | done |
| AC-03 | Empty radius shows nearest copy + the radius that reaches it (#335) | API + Unit + E2E | `e2e/nearby-stock.spec.ts`, `NearbyStockPage.test.tsx`, `test_nearby_stock_api.py`; `e2e-system/…` (#95) | done |
| AC-04 | Invalid or unknown ZIP: inline error, no request; a new ZIP is used on Enter or on leaving the field | Unit + E2E | `NearbyStockPage.test.tsx`, `test_nearby_stock_api.py`; `e2e-system/…` (#95) | done |
| AC-45 | Nearby opens the last album opened on this device; scanning and adding a record doesn't change it | Unit + E2E | `NearbyTab.test.tsx`, `e2e/nearby-tab.spec.ts` | done |
| AC-46 | No album yet, or it's gone: record shops near you | API + Unit + E2E | `test_nearby_shops_api.py`, `NearbyTab.test.tsx`, `e2e/nearby-tab.spec.ts` | done |
| AC-47 | One search API: words, every filter and the sort, in any combination | API | `test_search_filters_api.py` | done |
| AC-48 | One Search page: filters hidden until asked for, a panel or a sheet, nothing moves | Unit + E2E | `SearchPage.test.tsx`, `e2e/search.spec.ts` | done |
| AC-49 | Hidden filters stay on, are counted, and come off alone or all at once; year lists | Unit + E2E | `search.test.ts`, `SearchPage.test.tsx`, `e2e/search.spec.ts`, `e2e-system/search.spec.ts` | done |
| AC-50 | Artists above albums; one next step when nothing is found | Unit + E2E | `SearchPage.test.tsx`, `e2e/search.spec.ts` | done |
| AC-51 | Old Genre, Year, results and Artists links open the new page | Unit + E2E | `search.test.ts`, `SearchPage.test.tsx`, `e2e/search.spec.ts` | done |
| AC-52 | Crate-digging route: the best 2 shops, or up to 4 | API + Unit + E2E | `test_route_plan.py`, `test_route_api.py`, `RoutePage.test.tsx`, `WishlistPage.test.tsx`, `e2e/route.spec.ts`, `e2e-system/route.spec.ts` | done |
| AC-53 | Stops in the shortest order, miles that add up, what's left out, Start in Maps | API + Unit + E2E | `test_route_plan.py`, `test_route_api.py`, `RoutePage.test.tsx`, `StockMap.test.tsx`, `e2e/route.spec.ts` | done |
| AC-54 | Only copies worth the trip | API | `test_route_api.py` | done |
| AC-55 | Empty wishlist, or nothing in range | API + Unit + E2E | `test_route_api.py`, `RoutePage.test.tsx`, `e2e/route.spec.ts`, `e2e-system/route.spec.ts` | done |
| AC-56 | Errors, unknown ZIP, late answers, signed out | Unit + E2E | `RoutePage.test.tsx`, `e2e/route.spec.ts` | done |
| AC-57 | Estimated value: right pressing and condition, owner only, never kept | API + Unit + E2E | `test_copy_value.py`, `CopyValueCard.test.tsx`, `e2e/value.spec.ts` | done |
| AC-58 | No estimate: says why, never a wrong amount | API + Unit + E2E | `test_copy_value.py`, `CopyValueCard.test.tsx`, `e2e/value.spec.ts` | done |
| AC-59 | "You paid" total | API + Unit + E2E | `test_copy_value.py`, `CollectionPage.test.tsx`, `e2e/value.spec.ts`, `e2e-system/collection.spec.ts` | done |
| AC-60 | Record Store Day: when it shows | API + Unit + E2E | `test_drop_day_api.py`, `DropDayPage.test.tsx`, `e2e/drop-day.spec.ts`, `e2e-system/drop-day.spec.ts` | done |
| AC-61 | Releases, shops taking part, and every empty or failing state | API + Unit + E2E | `test_drop_day_api.py`, `DropDayPage.test.tsx`, `e2e/drop-day.spec.ts` | done |
| AC-62 | My list: saved, private, put back on failure, exported, deleted | API + Unit + E2E | `test_drop_day_api.py`, `DropDayPage.test.tsx`, `e2e/drop-day.spec.ts`, `e2e-system/drop-day.spec.ts` | done |
| AC-63 | Drop-day route: at most four, picks first, then closest | API + Unit + E2E | `test_drop_day_api.py`, `DropDayPage.test.tsx`, `e2e/drop-day.spec.ts`, `e2e-system/drop-day.spec.ts` | done |
| AC-64 | Loading the yearly files, again and with mistakes | API | `test_load_drop_day.py` | done |
| AC-05 | 8-day-old unverified listing warns, on Nearby and on its hold-or-buy page | Unit + E2E | `test_freshness.py`, `test_nearby_stock_api.py`, `test_handoff_api.py`, `RecordPage.test.tsx`, `e2e/handoff.spec.ts` | done |
| AC-06 | 2 missing reports in 24 h: flagged, sorts last | Unit + API | `test_freshness.py`, `test_nearby_stock_api.py` | done |
| AC-07 | Second report the same day: 429 + message | API | `test_reports_api.py`, `ReportPage.test.tsx`, `e2e/reports.spec.ts` | done |
| AC-08 | Heart twice adds then removes, survives reload | E2E | `e2e/wishlist.spec.ts`, `e2e-system/wishlist.spec.ts`, `WishlistPage.test.tsx`, `test_wishlist_api.py` | done |
| AC-09 | Duplicate pressing warns, "Add as 2nd copy" | Unit + E2E | `test_collection_api.py`, `CollectionPage.test.tsx`, `e2e/collection.spec.ts`, `e2e-system/collection.spec.ts` | done |
| AC-10 | Hand-off purchase moves wishlist → collection | E2E | `test_handoff_api.py`, `RecordPage.test.tsx`, `e2e/handoff.spec.ts`, `e2e-system/handoff.spec.ts` | done |
| AC-11 | Discogs import skips existing releases | API | `test_discogs_import.py`, `ImportPage.test.tsx`, `e2e/import.spec.ts` | done |
| AC-12 | Search waits for 2+ characters and a pause | Unit | `SearchPage.test.tsx` (debounce), `test_search_api.py`, `test_search_words.py` (words match from their start, #215), `e2e/search.spec.ts`, `e2e-system/search.spec.ts` | done |
| AC-13 | New account is private; others get 404 | API | `test_auth_api.py`, `test_auth_google.py`, `test_account_api.py` (new accounts private); `test_wishlist_api.py`, `test_collection_api.py` (others get 404); `e2e-system/you.spec.ts` | done (a public profile page comes with sharing, Later) |
| AC-14 | "Match system" follows device dark mode | E2E | `e2e/nearby-stock.spec.ts`, `theme.test.ts`, `e2e/you.spec.ts`, `YouPage.test.tsx` | done |
| AC-15 | Account delete removes data and sign-in | API + E2E | `test_account_api.py`, `YouPage.test.tsx`, `e2e/you.spec.ts`, `e2e-system/you.spec.ts` | done |
| AC-16 | Never more than 60 Discogs calls per 60 s | Integration | `test_catalog_import.py` (100 queued jobs in a rolling window; restart), `test_inventory.py` (shared quota), on SQLite and in the MySQL integration job | done |
| AC-17 | Shops without online inventory listed apart, by distance, no price | API + Unit + E2E | `test_nearby_stock_api.py`, `StoreCard.test.tsx`, `NearbyStockPage.test.tsx`, `e2e/nearby-stock.spec.ts`, `e2e-system/nearby-stock.spec.ts` | done |
| AC-18 | A "present" report moves the shop into the stock list | API + E2E | `test_reports_api.py`, `ReportPage.test.tsx`, `e2e/reports.spec.ts` (the system spec stays read-only: it shares the sample seed) | done |
| AC-19 | Verify link signs in once, expires after 24 h | API + E2E | `test_auth_api.py`, `e2e/auth.spec.ts`, `e2e-system/auth.spec.ts` | done |
| AC-20 | Same answer whether or not an email has an account | API | `test_auth_api.py`, `test_rate_limits.py`, `test_email.py` | done |
| AC-21 | Reset ends every session; link once, within 1 h | API + E2E | `test_auth_api.py`, `e2e/auth.spec.ts` | done |
| AC-22 | New arrivals: in stock, first seen in 14 days, newest first; no stale Discogs; first sync isn't new | API + E2E | `test_stores_api.py`, `StorePage.test.tsx`, `e2e/stores.spec.ts`, `e2e-system/stores.spec.ts` | done |
| AC-23 | Follow sticks, is private, in data download, deleted with the account | API + E2E | `test_stores_api.py`, `StorePage.test.tsx`, `e2e/stores.spec.ts`, `e2e-system/stores.spec.ts` | done |
| AC-24 | Wishlist matches follow the pressing rule | API | `test_stores_api.py` | done |
| AC-25 | An alert notifies once, only for a copy meeting price, distance, condition and pressing | API + E2E | `test_alerts_api.py`, `AlertsInbox.test.tsx`, `e2e/alerts.spec.ts`, `e2e-system/alerts.spec.ts` | done |
| AC-26 | A drop under the alert price is a "Price drop" | API | `test_alerts_api.py` | done |
| AC-27 | A followed shop's new arrivals notify once per batch | API | `test_alerts_api.py` | done |
| AC-28 | Kinds turned off never notify; digests wait for their time | API + E2E | `test_alerts_api.py`, `YouPage.test.tsx`, `e2e/alerts.spec.ts` | done |
| AC-29 | A hold on a listed copy is waiting, then expired | API + E2E | `test_holds_api.py`, `Holds.test.tsx`, `e2e/holds.spec.ts`, `e2e-system/holds.spec.ts` | done |
| AC-30 | Extend, Hold it again, Cancel follow their limits | API + E2E | `test_holds_api.py`, `Holds.test.tsx`, `e2e/holds.spec.ts` | done |
| AC-31 | Picked up adds the copy and leaves the wishlist | API + E2E | `test_holds_api.py`, `Holds.test.tsx`, `e2e/holds.spec.ts`, `e2e-system/holds.spec.ts` | done |
| AC-32 | Hold reminders: once each, instant, not for short holds, off when turned off | API + E2E | `test_holds_api.py`, `e2e/holds.spec.ts` | done |
| AC-33 | A barcode finds its pressings, owned and wanted | API + E2E | `test_scan_api.py`, `test_catalog_import.py`, `ScanPage.test.tsx`, `e2e/scan.spec.ts`, `e2e-system/scan.spec.ts` | done |
| AC-34 | No match offers text search; bad lengths refused | API + E2E | `test_scan_api.py`, `ScanPage.test.tsx`, `e2e/scan.spec.ts`, `e2e-system/scan.spec.ts` | done |
| AC-42 | A barcode only Discogs has is saved and found; signed out, sign in and come back to it | API + Unit + E2E | `test_scan_api.py`, `ScanPage.test.tsx`, `e2e/scan.spec.ts` | done |
| AC-43 | Discogs has no official vinyl either (none, or only bootlegs): says so, not asked again for 24 h | API + Unit | `test_scan_api.py`, `ScanPage.test.tsx` | done |
| AC-44 | Discogs slow, failing or out of calls: quick answer, Try again, not remembered | API + Unit + E2E | `test_scan_api.py`, `ScanPage.test.tsx`, `e2e/scan.spec.ts` | done |
| AC-35 | Upload, position and save a profile photo; it shows on You and in the header | API + Unit + E2E | `test_photo_api.py`, `photo.test.ts`, `ProfilePhoto.test.tsx`, `e2e/photo.spec.ts`, `e2e-system/photo.spec.ts` | done |
| AC-36 | Wrong type, too big, empty, broken, tiny or huge pictures and bad crops are refused; the old photo stays | API + Unit + E2E | `test_photo_api.py`, `photo.test.ts`, `ProfilePhoto.test.tsx`, `e2e/photo.spec.ts`, `e2e-system/photo.spec.ts` | done |
| AC-37 | The stored photo has no EXIF (location), XMP or other metadata | API | `test_photo_api.py` | done |
| AC-38 | Remove brings the initials back; in data download; deleted with the account; only the owner can load it | API + Unit + E2E | `test_photo_api.py`, `ProfilePhoto.test.tsx`, `e2e/photo.spec.ts` | done |
| AC-39 | The camera reads barcodes with the browser's own reader or the in-page one (Safari, iPhone, Firefox) | Unit + E2E | `scan.test.ts`, `ScanPage.test.tsx`, `e2e/scan-camera.spec.ts` (real decoding in Chromium, WebKit and Firefox) | done |
| AC-40 | Camera refused, reader not loading, no camera, nothing in view: says why, typing still works | Unit + E2E | `scan.test.ts`, `ScanPage.test.tsx`, `e2e/scan-camera.spec.ts` | done |
| AC-41 | Inline messages: green 8 s, red one-tap 10 s or next tap, form errors stay; pause, close, shown once | Unit + E2E | `FlashNotice.test.tsx`, `YouPage.test.tsx`, `StorePage.test.tsx`, `e2e/messages.spec.ts` | done |

Spec rules without an AC id are tested the same way and named by rule in the test:

| Rule | Tests |
| --- | --- |
| Nearby stock rule 11 (#291): the chosen shop's card, outlines, keyboard, pins apart at every zoom, tiles while dragging; long names stay inside the card from 320 to 1920 px; a shop's number chooses its pin (#337) | `spreadPins.test.ts`, `StockMap.test.tsx`, `e2e/map-popup.spec.ts`, `e2e/nearby-stock.spec.ts` |
| Account settings rule 2 (#308): one page, jump links, old links, Back, messages beside their setting; nothing cut off or overlapping from 320 to 1920 px, with long names and every error | `YouPage.test.tsx`, `e2e/you.spec.ts`, `e2e/a11y.spec.ts` |
| Account settings rule 6 (#299): sign-out and delete errors under their own buttons, only the latest | `YouPage.test.tsx`, `e2e/you.spec.ts` |
| Account settings rule 4, Dark mode switch (#309): both directions, from Match system, a failed save, quick flips, after a reload, signed in and out | `ThemeSwitch.test.tsx`, `e2e/theme-switch.spec.ts` |
| Collection rule 1 (#187): Add a record searches, then fills in the form; the pencil changes the record | `CollectionPage.test.tsx`, `e2e/collection.spec.ts`, `e2e-system/collection.spec.ts` |
| Alerts and notifications rules 1 to 5 (#311): every kind, everything that must stay quiet, digests at 6 pm Eastern all year, the bell and the inbox asking at once, the longest names, a late count | `test_alerts_api.py`, `test_concurrency.py`, `test_seed_notifications.py`, `InboxLink.test.tsx` |
| Collection rule 1, after adding (#180 B2): back to the album or to Collection with "Just added", and a link to the copy | `CollectionPage.test.tsx`, `e2e/collection.spec.ts` (B2), `e2e/lists.spec.ts`, `e2e-system/collection.spec.ts` |
| Messages rule 1, sending the sign-up link again (#321): refusals and no connection are errors, one message at a time, on all three pages that offer it | `AuthPages.test.tsx`, `e2e/auth.spec.ts` |
| UI audit picks (#180): Collection "+" and Import banner on phones (Q10), grades in one row (Q11), narrow headings (Q12, Q13), preview-address banner (B1) | `CollectionPage.test.tsx`, `AddressBanner.test.tsx`, `test_hosting.py`, `e2e/collection.spec.ts` (UI audit picks), `e2e/states.spec.ts` (Q13) |
| Collection rule 2: only the pressing is required; "Add condition" nudge; every grade saves and lists | `test_collection_api.py` (all 7 × 7 grade pairs, pressing-only add), `CollectionPage.test.tsx`, `e2e-system/collection.spec.ts` (each grade through the UI) |
| Collection rule 4: the list is a table on computers and one row per record on phones, with nothing cut off | `CollectionPage.test.tsx`, `e2e/collection.spec.ts` |
| Collection rule 5 (#300): the sort and view buttons stay put when a slow first load finishes: full, empty, no prices, or an error | `CollectionPage.test.tsx`, `e2e/no-jumps.spec.ts` |
| Collection rule 6: adding a copy, or switching one to another pressing, takes the album off the wishlist unless the wish is for another pressing | `test_collection_api.py` (add and edit), `test_handoff_api.py`, `test_discogs_import.py`, `CollectionPage.test.tsx`, `RecordPage.test.tsx`, `e2e-system/collection.spec.ts` (add, and the owner's edit steps) |
| Monthly catalog import (#215): artists without an id, broken records, only what vinyl needs, any batch size, unchanged rows left alone, few queries; only the formats and countries asked for | `test_catalog_dump.py`, `test_catalog_import.py` |
| Only the albums in a list (#344): their artists and pressings and nothing else, accounts and wishlists untouched, a bad list stops before the database, missing albums are named, the committed list is valid | `test_catalog_dump.py` |
| Names people know (#353): no Discogs number on an artist from the files, a credit or the API; artists with one name stay apart; every known album is found by its common name and Discogs'; the migration cleans stored names | `test_catalog_dump.py`, `test_search_words.py`, `test_migrations.py` |
| Artist bios without Discogs codes (#355): every kind of code, unknown ids, cut-off codes, ordinary brackets, an empty or very long bio; names from the files, with and without the labels file; bios already stored (the migration) | `test_bios.py`, `test_migrations.py` |
| Apple Music button (#351): right album, wrong album, same title in another year, editions, nothing found, limit reached, no connection, a bad answer, going on after a stop; the button opens the album or a search | `test_apple_music.py`, `AlbumPage.test.tsx`, `e2e/album.spec.ts` |
| Worker lock (#215): one worker at a time, checked before every pass; taken again after MySQL drops an idle connection; stops if another worker has it | `test_worker.py` (the real lock on MySQL only) |
| Discogs import rule 5 (#320): one import's bad answer doesn't stop other imports or catalog lookups; tried five passes, then failed with a reason; nothing added twice | `test_discogs_import.py`, `test_worker.py` |
| Discogs import rule 1: disconnect at any time, including during an import, which stops it | `test_discogs_import.py`, `ImportPage.test.tsx` |
| Search rule 1: "Browse <genre or style> →" from the search box | `test_search_api.py`, `SearchPage.test.tsx`, `e2e/search.spec.ts`, `e2e-system/search.spec.ts` |
| Search rule 3: one or more genres or styles (suggested as you type), and years | `test_search_api.py`, `SearchPage.test.tsx`, `e2e/search.spec.ts`, `e2e-system/search.spec.ts`; #179 Genre and Year tabs, several genres, suggestions: `test_search_api.py` (several genres, year alone, limits), `SearchPage.test.tsx`, `e2e/search.spec.ts` (four tabs at 344 px), `e2e-system/search.spec.ts` |
| Navigation rules 1–5: icons and labels, bottom bar vs sidebar by window size, collapsible sidebar remembered, one-row header from 600 px; #239 logo, expand button and account menu in the sidebar; #250 no Sign in button on the sign-in screens, and Wishlist or Collection current there; new pages open at the top, Back keeps your place | `MainNav.test.tsx`, `Account.test.tsx`, `ScrollToTop.test.tsx`, `e2e/navigation.spec.ts` |
| Store profiles rules 1–4 (#53): shop page, stock summary, hours, new arrivals, wishlist matches, follow | `test_stores_api.py`, `StorePage.test.tsx`, `e2e/stores.spec.ts`, `e2e/a11y.spec.ts` (/stores/1 signed in and out), `e2e-system/stores.spec.ts` |
| Alerts and notifications rules 1–6 (#51): Alert me, inbox, unread count, You › Notifications | `test_alerts_api.py`, `AlertsInbox.test.tsx`, `YouPage.test.tsx`, `e2e/alerts.spec.ts`, `e2e/a11y.spec.ts` (/inbox, alert, notifications), `e2e-system/alerts.spec.ts` |
| Holds rules 1–8 (#52): I asked them to hold it, Holds, Hold expired, reminders | `test_holds_api.py`, `Holds.test.tsx`, `e2e/holds.spec.ts`, `e2e/a11y.spec.ts` (/holds, /holds/1, /holds/2), `e2e-system/holds.spec.ts` |
| Barcode scan rules 1–4 (#50): camera (BarcodeDetector) and typed barcode, match, no match; Back keeps the result (#301) | `test_scan_api.py`, `ScanPage.test.tsx` (camera mocked), `e2e/scan.spec.ts`, `e2e/a11y.spec.ts` (/scan signed in and out), `e2e-system/scan.spec.ts` |
| Privacy › Policies: both pages signed out, 18+, linked from the footer, You › Account, sign-up and sign-in | `LegalPages.test.tsx`, `YouPage.test.tsx`, `e2e/a11y.spec.ts` (both pages, axe + 44 px), `visual/screens.spec.ts` (privacy) |

## Test data

| Data | Where | Used by |
| --- | --- | --- |
| Per-test rows | Built inside each pytest test on a fresh in-memory SQLite database (`backend/tests/conftest.py`) | Unit and API tests |
| Frozen clock | `NOW` in `backend/tests/helpers.py`, injected via the `get_now` override | Anything time-based (freshness, reports) |
| Fixture files | `backend/tests/fixtures/` (small Census ZIP files) | ZIP loader tests; the system run loads ZIPs 06010 and 10011 from here |
| Demo seed | `backend/scripts/seed_sample.py`: fictional NYC shops around 10011 | Local development; system tests (#95) |
| Test-data seed | `backend/scripts/seed_test_data.py` (#96), made-up 00xxx ZIPs | Integration and system tests that need every rule |
| Mocked API responses | Inline in each `frontend/e2e/*.spec.ts` via `page.route` | E2E (mocked) |

The test-data seed (#96) contains, by store name:

- `Edge 10/25/50/100 mi`: exactly on each radius from ZIP `00001`; `Past … mi`: 0.1 mi beyond
- `Tier verified`, `Tier current`, `Tier out of date`, `Tier reported missing`: one listing per freshness tier
- ZIP `00002`: every radius empty; ZIP `00000`: deliberately not loaded (404)
- "Test Album" with two pressings, and user `test-collector` who owns one (duplicate warning)

Load it with `python -m scripts.seed_test_data` after `alembic upgrade head`. Times are relative to
the moment it loads, and loading twice is a no-op.

## Mocking rules

- **Discogs, Places, Google, Resend and Apple are always mocked** in automated tests. No test may call a real outside
  API, and CI has no keys for them.
- Backend: replace the client at its boundary (a fake client or `monkeypatch`), never by
  patching `httpx` globally. Rate-limit tests use a fake clock, not real waiting.
- Frontend unit tests: stub `fetch` with `vi.spyOn(globalThis, 'fetch')`.
- E2E (mocked): fake the API with `page.route`. The system tests mock nothing, so they must not
  reach outside services either.
- Sign-in: pytest runs with `EMAIL_BACKEND=memory` (`conftest.py`) and fakes Google's token and
  key endpoints with an httpx `MockTransport` (`test_auth_google.py`); the Resend backend is
  tested the same way. The local system run uses `EMAIL_BACKEND=file` and reads the link from
  the file. Tests also use cheap Argon2 settings so hashing stays fast.
- The only real Discogs call is the nightly smoke test (#69, `.github/workflows/discogs-smoke.yml`,
  `backend/scripts/discogs_smoke.py`): two read-only GETs through the worker's queue and parser,
  scheduled and on demand, never on PRs. It needs the `DISCOGS_TOKEN` repository secret.
- `scripts/check_production.py` (#215) is run by hand against a deployed app, never by tests or
  CI; `test_check_production.py` fakes the app with an httpx `MockTransport`.

## CI gates

Every PR runs `backend`, `frontend`, `e2e`, Branch policy (`check`), Dependency review, CodeQL
and Labeler. Required before merging:

| Target branch | Required checks |
| --- | --- |
| `develop` | `backend`, `frontend`, `e2e`, `dependency-review`, CodeQL (no high alerts), conversations resolved |
| `staging`, `main` | `backend`, `frontend`, `e2e`, `check`, CodeQL (no high alerts) |

`integration` (#94) and `system` (#95) run on every PR once merged. Add them to the rulesets
after they have run once (see [BRANCHING.md › One-time GitHub settings](BRANCHING.md#one-time-github-settings)).

## Test coverage

Coverage shows which lines the tests run, so gaps are easy to spot. Every PR's CI run lists it on
the run's **Summary** page, lowest first. It never fails a PR: a number is a poor reason to
merge or not (#305).

Run it yourself: `pytest --cov` in `backend/`, `npm run coverage` in `frontend/`.

| | Before #305 | After |
| --- | ---: | ---: |
| Backend, lines and branches | 95% | 98% |
| Frontend, lines | 93% | 95% |
| Frontend, branches | 82% | 84% |

The frontend numbers count unit tests only. Browser tests (`e2e/`) aren't counted, so a low
number there can still be well tested.

**Filled in #305,** the paths where a miss would hurt most:

- Every `/api/me` route refuses signed-out visitors, and another person's things answer 404 and don't change (`test_private_routes.py`; new routes are picked up by themselves)
- Google sign-in and email links that go wrong, account deletion, photos (`test_auth_google.py`, `test_auth_api.py`, `test_account_api.py`, `test_photo_api.py`, `AuthPages.test.tsx`)
- The worker and monitoring (`test_worker.py`, `test_monitoring.py`)
- Saving or removing a copy, holds and the Discogs import when the server refuses or is down (`CollectionPage.test.tsx`, `Holds.test.tsx`, `ImportPage.test.tsx`)

**Known gaps, left on purpose:**

| Where | Why |
| --- | --- |
| `StockMap.tsx`, `RouteMap.tsx`, `OnlineSellers.tsx` | They need a real browser: covered by `e2e/nearby-stock.spec.ts` and the route tests instead |
| `rate_limit.py`, `db.py` | MySQL deadlock retries and clean-up that runs at random: hard to cause on demand |
| `discogs.py` | Waiting and retrying against the real Discogs, which tests never call |

## Performance baseline

k6 load tests for nearby stock and search (`perf/`, #71). They run on every pull request into
`staging` and `main` (#310), so a slowdown shows before it reaches people, and by hand with
Actions › Performance baseline. They don't run on pull requests into `develop`: about four minutes
each for little gain. 10 virtual users for a minute each, against MySQL with the sample seed. Any
answer other than 200 is printed in the log.

It isn't a required check yet: a red run doesn't block merging, but look at it before you do.
Making it required is the owner's choice, once it has run on a few promotions.

Baseline recorded 2026-10-29 on a local Mac (API with 2 workers, MySQL 8.4 in Docker):

| Endpoint | Median | p95 | Threshold (fails the run) |
| --- | --- | --- | --- |
| `GET /api/albums/{id}/stock` | 37 ms | 73 ms | p95 < 300 ms |
| `GET /api/search` | 49 ms | 77 ms | p95 < 400 ms |
| `GET /api/browse` | 47 ms | 72 ms | p95 < 400 ms |

Zero errors across 2,621 requests. Thresholds sit about 4–5× above the baseline to absorb
slower CI runners; if a change legitimately needs more, record the new numbers here and raise
the threshold in the same PR.

**On GitHub's machines** (six runs in a row on 2026-12-29, no failed requests, #310), p95 was 10–15 ms for stock and 16–104 ms for search and
browse, so the limits don't fail a good pull request on a slow machine. With half a second added to
every answer on purpose, p95 was about 515 ms and the run failed.

**Page load speed: not tested, on purpose (2026-12-29, #310).** Timing a real page on GitHub's
shared machines swings too much to trust, and it wouldn't include Vercel's network. The main script
is 183 KB compressed, and the barcode reader loads only on Scan. Look at it again if the app starts
to feel slow, or if that script grows past about 250 KB.

### Search on a large catalog (#260)

`backend/scripts/seed_large_catalog.py` fills a separate `…_bench` database with 50,000 made-up
albums, 30 shops and 30,000 listings; `--time` times the broadest searches. Medians recorded
2026-12-27 on a local Mac (MySQL 8.4 in Docker, 25 mi), before and after nearby store counts
moved into one grouped query:

| Search | Before | After |
| --- | --- | --- |
| Rock, in stock near me | 29,508 ms | 153 ms |
| Rock, in stock near me, page 20 | 30,967 ms | 153 ms |
| 1970s, in stock near me | 10,461 ms | 107 ms |
| Rock, most popular | 1,563 ms | 108 ms |
| Rock, most popular, in stock nearby | 425 ms | 158 ms |

The aim is under about 500 ms. `test_search_api.py` (`test_260_…`) fails if the number of
queries grows with the number of albums, so it can't quietly get slow again.

**The real catalog (#215).** 1,656,425 releases and 705,735 albums from the December 2026 Discogs files, on a local Mac
(MySQL 8.4 in Docker, 256 MB buffer pool, 50 mi), recorded 2026-12-30. Whole requests: the first, then a repeat.
Before, a word search took about two minutes. With a 1 GB buffer pool, repeats take about the same.

| Request | First | Repeat |
| --- | --- | --- |
| "fleetwood mac" | 0.1 s | 0.1 s |
| "love" | 0.9 s | 0.2 s |
| "th" (the broadest two letters) | 1.9 s | 1.2 s |
| Browse Rock | 1.3 s | 1.1 s |
| Browse Rock, LP only | 3.3 s | 3.2 s |
| Every genre with its styles (browsers keep it 10 minutes) | 4.9 s | 3.3 s |
| Artist page, Fleetwood Mac | 0.5 s | 0.1 s |
| Album page, nearby stock | under 0.1 s | under 0.1 s |

## Running tests locally

Commands are in [README.md › Tests](../README.md#tests). In short: `pytest` in `backend/`,
`npm test` and `npm run e2e` in `frontend/`; MySQL and system runs need `docker compose up -d`
first.

## Staging sign-off

For every `develop → staging` promotion, open a
[Release sign-off issue](../.github/ISSUE_TEMPLATE/release-signoff.md). Record the staging
commit SHA, CI/Deploy/Staging system run URLs, manual results at 390/1440 px in light/dark
mode, known issues and go/no-go. Before merging its `staging → main` promotion:

1. All CI checks on the promotion PR are green.
2. The staging deploy finished and its post-deploy check passed (#82, once hosting exists).
3. System tests against staging passed (#67, once hosting exists).
4. Walk through the manual checklist below on staging, on a phone and a desktop browser.
5. Note known issues in the promotion PR, then merge with **Create a merge commit**.

## Manual and exploratory checklist

Run on staging before each release, at phone and desktop size, in light and dark mode:

- [ ] Core loop: search → album → wishlist → nearby stock → hand-off → collection
- [ ] ZIP entry: valid, 4 digits, unknown ZIP, PO-box-only ZIP (e.g. 06011)
- [ ] Every radius (10, 25, 50, 100) and the empty-radius "Try … mi" action
- [ ] Stale and reported-missing listings show their labels
- [ ] Keyboard only: every control reachable and visibly focused; no traps
- [ ] Screen reader spot check (VoiceOver): headings, buttons and alerts are announced
- [ ] Slow network (DevTools "Slow 3G"): loading states show; nothing double-submits
- [ ] API down (stop the backend): "Can't reach Binhopper right now." and Try again works
  (automated for every screen in `e2e/states.spec.ts`, #45; still worth one look on a real phone)
- [ ] Sign-in: create an account, open the emailed link, sign out, sign in; forgot password → reset;
  Continue with Google (staging: only your own email gets mail, only Google test users can sign in)
- [ ] Privacy: a second account can't see the first account's collection or wishlist
- [ ] Anything that felt confusing: file an issue

### Phase 4 nearby map coverage

`test_online_sellers.py` names AC-03/04 for encoded album search links, missing
artists' official shops, unsafe URLs and unknown/expired albums. Nearby stock
continues to cover AC-01–06. `StoreCard.test.tsx` covers AC-05's callable stale
stock and directions without a precise-origin parameter. Playwright nearby-stock
cases cover map pins refreshing with ZIP/radius, AC-03 widening/online fallback,
AC-04 invalid ZIP, stale calls, and screenshots at 390/1440 in light/dark modes.
`frontend/test/fixtures.ts` automatically intercepts external map/Discogs services
for **both** browser suites. System tests retain the real app API and MySQL.

### Shop directory (#47)

`test_shop_directory.py` uses a small fictional CSV, generated JSON/PBF fixtures
and MockTransport website responses: verified-only loading, override, stable-key
upserts, absence/closure retirement, reactivation, invalid-file rollback,
nullable OSM provenance, three OSM geometry kinds, robots/page limits, seller
link evidence and private-address rejection. AC-01 tests exclude inactive shops
from nearby stock and search/album/artist summaries and inventory scheduling.
`test_migrations.py` checks legacy-key backfill. The system suite checks public
OSM attribution at both widths. No tests/CI read data/raw or fetch real services.

## Checking notifications by hand on staging (#311)

`backend/scripts/seed_notifications.py` gives one account one of each notification, plus stock that
must *not* notify (too far, too expensive, too worn, sold; all named WRONG). Staging and local only:
it refuses in production.

1. Set a home ZIP in You › Settings on staging, and note your username.
2. In Railway › staging › `api` › Settings, add `&& python -m scripts.seed_notifications <username>` to the
   end of the pre-deploy command, and redeploy.
3. Open the app. The inbox should have five notifications: in stock, price drop, two new arrivals,
   a hold that ends soon and a hold that has ended. Nothing should say WRONG.
4. Open each one: it should lead to the right shop, album or hold, and the bell should count down.
5. To check a setting (a kind turned off, Daily, Weekly), change it in You › Notifications and redeploy: each run starts over.
6. When you're done, run it once with `--remove` after the username, then take it out of the pre-deploy command.
