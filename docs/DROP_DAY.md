# Record Store Day: loading it each year

Binhopper shows Record Store Day from six weeks before the day until it's over (SPEC.md › Record
Store Day). Everything on the page comes from two spreadsheets loaded by hand: the app never
fetches the list, and never guesses what a shop will have.

Until a day is loaded, the app shows nothing about it. So a year that's missed is quiet, not wrong.

## Each year

1. **January:** confirm the official date on recordstoreday.com. For 2027, April 17 (a Saturday) is
   widely expected but wasn't officially announced as of 2026-12-28.
2. **About seven weeks before:** make `shops.csv` with the shops you know are taking part, and an
   empty `releases.csv` (just its first row). Load both. The page then says the list isn't out yet
   and shows the shops.
3. **When the list is announced:** fill in `releases.csv` and load it again.
   **First check that the official list may be reused in an app**, or ask Record Store Day. Facts such
   as artist, title and format are usually fine to list; don't copy descriptions or pictures.
4. **Until the day:** as shops tell you their door times and stock, update `shops.csv` and load it again.

Nothing needs removing afterwards: the page hides itself.

## The two files

Save each spreadsheet as **CSV UTF-8**. The first row must be exactly as shown.

`releases.csv`:

```csv
key,artist,title,format,details
night-garden,Lowlight Choir,Night Garden,2×LP,"Smoke vinyl · 3,000 copies"
demos-and-detours,Marisol Kane,Demos & Detours,10″,Picture disc
```

- `key` is a short name you make up: small letters, numbers and dashes. **Never change a key once it's
  loaded:** people's lists are tied to it. Artist, title and the rest can be corrected at any time.
- `format` and `details` can be empty.

`shops.csv`:

```csv
shop_key,doors,expects
spin-cycle-records-new-york,Doors 7 am · Line wristbands at 6,night-garden demos-and-detours
second-pressing-brooklyn,,none
groove-merchant-montclair,,
```

- `shop_key` is the shop's key in `data/shops/*.csv`; the shop must already be loaded.
- `doors` is shown as written. Empty shows "Door time not shared yet".
- `expects` is the release keys the shop **has told you** it expects, separated by spaces. `none`
  means it told you it expects none of them. Empty means it hasn't said, shown as "Stock not shared yet".

## Loading them

From `backend/`, check first, then load:

```bash
python -m scripts.load_drop_day 2027-04-17 --releases releases.csv --shops shops.csv --check
python -m scripts.load_drop_day 2027-04-17 --releases releases.csv --shops shops.csv
```

- Each file is the complete list, so run it again after any change. Leave a file out to keep what's loaded.
- A mistake in a file says which row, and nothing changes.
- If a release that's on someone's list is missing from the file, it stops and says so. If it really
  was withdrawn, add `--remove-picks`.
- If the date was wrong, load the right one, then ask for the old one to be removed.

For production, use the `run` helper in [DEPLOY.md › Loading production data](DEPLOY.md#loading-production-data):
`run load_drop_day 2027-04-17 --releases … --shops …`. Take a backup first.

## Trying it out

`python -m scripts.seed_drop_day` adds a made-up Record Store Day 12 days from now to the sample data
(after `seed_sample`), for local work or a look on staging. It refuses to run without the sample shops.
Never run it in production.
