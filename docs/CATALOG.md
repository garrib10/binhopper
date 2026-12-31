# Catalog import and worker

Catalog names, artists, genres, tracklists and vinyl pressings come from the monthly
Discogs CC0 dumps. API lookups are only for missing catalog records and remote cover/photo
URLs. Inventory synchronization belongs to #90, not this worker.

## Local offline sample

From backend, with the virtualenv active and MySQL running:

```bash
alembic upgrade head
python -m scripts.import_discogs_dump --sample
```

The committed fixture contains 30 real vinyl releases, 30 masters and 21 credited artists.
See tests/fixtures/discogs_cc0/README.md for exact source/provenance and CC0 license.
Import is repeatable by Discogs artist/master/release IDs; existing local sample data is
not overwritten by title. Releases without a master use a negative release ID internally
as an album identity; do not construct a Discogs master URL from those negative IDs.
Missing tracklists are filled from a vinyl release with its original side positions.

## Monthly full import (manual, never in tests/CI)

1. Open https://data.discogs.com/ and choose the same monthly artists, masters and releases
   dumps. Use the site's download links and checksum file. Direct anonymous S3 listing
   may be denied. Example URL pattern: `https://data.discogs.com/?download=data/YYYY/discogs_YYYYMM01_releases.xml.gz`.
2. Download all three `.xml.gz` files (and labels, for names in artists' bios) to a local directory with adequate free disk space;
   verify the published checksums. Do not commit full dumps or download them in CI.
3. Back up the destination database, migrate, then run from backend:

```bash
python -m scripts.import_discogs_dump --path /path/to/monthly-dumps
# Optional trial: only the first N vinyl releases, each with its album and artist:
python -m scripts.import_discogs_dump --path /path/to/monthly-dumps --limit 1000
```

What it stores (#215):

- Every **vinyl** release, and only the albums (masters) and artists those releases need. The full
  files hold about 10.3 million artists; about 1.1 million are the main artist on a vinyl release.
- An album whose main artist has no Discogs id uses its release's artist. If that has no id either,
  the release is skipped. So is a record that isn't valid XML. The total skipped is printed at the end.

**Part of the catalog.** Railway Hobby allows 5 GB for a database, and all of it needs about 7.7 GB. Three options
choose what to take, and can be combined:

```bash
python -m scripts.import_discogs_dump --path /path/to/monthly-dumps \
  --lps-only --no-bootlegs --countries "US, Canada, UK, Europe"
```

`--lps-only` leaves out singles and EPs. `--countries` uses Discogs' names; a release for several places
("UK & Europe") counts for each, and "Worldwide" always counts. "Europe" means releases labelled that, not every
European country, so add "Germany" and others by name. Use the same options each month: a narrower
run later doesn't delete what an earlier one stored.

Estimated from the December 2026 files (a 1-in-200 sample loaded into MySQL 8.4, no bootlegs):

| LPs and albums from | Releases | Albums | Database size |
| --- | --- | --- | --- |
| US | 1.04 million | 0.50 million | about 1.1 GB |
| US, Canada | 1.21 million | 0.55 million | about 1.3 GB |
| US, Canada, UK, Europe | 1.65 million | 0.70 million | about 1.6 GB |
| Everywhere | 3.74 million | 1.61 million | about 3.7 GB |

The third row, loaded in full, came to 1,656,425 releases, 705,735 albums and 1.36 GB, in 67 minutes on a laptop.
Search's word tables and indexes (`app/search_words.py`) then bring it to 2.0 GB. The import keeps those up to date and
refreshes MySQL's table statistics at the end; without that, some searches are many times slower. Timings are in
[TESTING.md › Search on a large catalog](TESTING.md#search-on-a-large-catalog-260).

**Only well-known albums (#344).** `data/catalog/well-known-albums.csv` lists 456 famous vinyl albums across
genres, for a small database that still answers "Rumours". `--albums` takes only the albums in a list, with their
artists and pressings, and works with the options above:

```bash
python -m scripts.import_discogs_dump --path /path/to/monthly-dumps \
  --albums ../data/catalog/well-known-albums.csv --lps-only --no-bootlegs --countries "US, Canada, UK, Europe"
```

With the December 2026 files that is 456 albums, 299 artists and 24,798 pressings. It took 6 minutes on a laptop, and
a database with the 30-release sample grew from 1.5 MB to 15 MB.

- The list is `discogs_master_id,artist,title`. The id is what counts (the number in
  `https://www.discogs.com/master/ID`). To add an album, add a line and run it again. A bad line stops the import before
  it opens the database, and a listed album with no fitting release is named at the end.
- Write the artist and title people use. The site shows Discogs' own names, but Search also finds an album by the list's
  (#353): "led zeppelin iv" finds "Untitled", and "gza" finds *Liquid Swords* by The Genius. They're kept in
  `albums.other_names`, and an import without the list leaves them alone. This works for albums on the list only: "gza"
  finds his album, not an artist page. A database loaded before #353 needs the list import once more.
- Taking an album off the list doesn't delete it from a database that has it.
- The files have no shop stock and no covers. These albums show "Not in stock nearby" until a shop's stock sync finds a
  copy, and the plain placeholder cover unless the worker is asked for the album (`--enqueue masters:ID`, below). Never
  add made-up stock.
- Accounts, wishlists, collections, shops and stock aren't touched.

How it runs: the artists and masters files are first staged in a temporary SQLite file (allow about
2 GB of free disk space on top of the dumps). Then the releases file is streamed and stored 1,000 releases at
a time, each batch with its own commit. If it stops part way, run it again: rows that already match
aren't written again, so next month's files also only write what changed. An album is filed under
Live or Compilations when most of its pressings say so. Discogs' number after an artist's name, as in "Adele (3)", is
left out; the Discogs id tells artists apart (#353).

**Artists' bios (#355).** Discogs writes links as codes: `[a46481]` is John Lennon. The import looks the ids up in the
artists and masters files, and in the **labels** file if it's in the same folder (`discogs_YYYYMM01_labels.xml.gz`, under
100 MB; optional), and stores plain text. An id it can't name becomes "another artist", "a label", "an album" or "a
record". Bios from the
API, and those stored before this, use the names the database has. Importing again gives them their full names, so do that soon
after deploying this. Keep the labels file in the folder every time: an import without it says so, and turns label names
back into "a label".

Discogs limits dump downloads. After HTTP 429, wait as long as its `Retry-After` header says, and
fetch one file at a time. Run one importer at a time, separately from the worker, and take a backup before a
large refresh. The importer does not scrape websites, fetch artwork or contact the Discogs API.

## Apple Music links (#351)

The Apple Music button on an album page opens the album when its page is known, and a search otherwise. After loading
albums, look the new ones up once, from backend:

```bash
python -m scripts.find_apple_music            # albums not looked up yet; --limit 50 for a trial
```

- It asks Apple's free [search](https://performance-partners.apple.com/search-api), which needs no key, and sends only
  the artist and title. At Apple's limit of about 20 calls a minute, 486 albums take a bit under half an hour. Visiting
  a page never asks Apple.
- A link is kept only when the artist, the title and the year (give or take one) all match; an edition like "(2011
  Remaster)" is fine. Expect a link for about three in four well-known albums. Nothing else from Apple is stored.
- Stop it any time and run it again: it goes on where it left off. If Apple says "too many" it waits,
  and after three albums in a row without an answer it stops. Run one at a time: two together would go over the limit.
- `--again` also looks up albums that were done before, the longest ago first. When an import changes an album's artist,
  title or year, its link goes and the next run looks it up again. An album without a year is skipped.

## Separate worker and gap queue

Set `DISCOGS_TOKEN` and optional `DISCOGS_USER_AGENT` on the backend worker, and on the API if
barcode scans should ask Discogs (#247); never anywhere else. Estimated values (#55) also need a switch
that's off by default (`docs/DEPLOY.md`). The default
agent identifies Binhopper and its repository. Never put the token in Vercel/VITE variables.

```bash
python -m app.worker --enqueue masters:123 --enqueue artists:456
# Useful for an operator-run single drain (still real API calls outside tests):
python -m app.worker --once --enqueue releases:789
# Normal long-running process:
python -m app.worker
```

In Railway add a **separate worker service** using the same backend source/root and environment
MySQL reference as the API, with its settings entered in the dashboard
([DEPLOY.md › Discogs worker](DEPLOY.md#discogs-catalog-and-inventory-worker-90)):
start command `python -m app.worker`, no pre-deploy command, no HTTP healthcheck and one replica. Use staging/main
source branches and Wait for CI as on the API. Deploy/migrate the API first before initially
starting the worker; the worker configuration intentionally does not run a competing Alembic
migration or expose a public domain. Keep staging and production databases separate. Do not start it inside
uvicorn. The worker holds a MySQL advisory lock and checks it before every pass, taking it again
if MySQL closed the connection. An overlapping worker waits 30 seconds for the lock, then exits
instead of creating a second queue (Railway's On Failure restart tries again). Request reservations persist in MySQL,
so restarts do not reset the rolling quota. All worker API calls share this queue; do not
create an independent API client for the future inventory job.

APScheduler drains durable jobs every five minutes with max_instances=1; successes refresh
in five hours, failures retry in five minutes. A rolling window permits at most 60 calls in
60 seconds (25 without a token); response quota/remaining/used headers may reduce the limit
or impose an additional wait. Failed requests consume reservations too. No retries bypass
the quota. Automated AC-16 tests queue 100 mocked jobs using a fake clock on SQLite and MySQL.

API-only records use `api_fetched_at`; remote image URLs use `cover_fetched_at` or
`image_fetched_at`. At six hours, API-only fields are scrubbed while preserving IDs/foreign
keys needed by user records, and image URLs are dropped. CC0 fields survive. Reader endpoints
must hide expired API-only records and images at request time even if the worker is down
(the screen PRs implement that guard). No image bytes are downloaded, cached or re-hosted.
Failed refreshes never extend a successful fetch timestamp. Albums/artist screens link a
followed Discogs attribution to their source record; image absence uses a placeholder.
