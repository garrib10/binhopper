# Binhopper: MVP Spec

As of Oct 22, 2026. Living copy: the Binhopper MVP Spec doc on claude.ai; update this file when it changes.

## Overview

Version 1 helps vinyl collectors find a record they want in a shop near them, then track it in their collection once they have it. It runs as a React web app on desktop and mobile browsers, backed by a Python (FastAPI) API and MySQL.

**Core loop:** search or browse → add to wishlist → see which nearby shops have it (ZIP + 10/25/50/100 mi radius) → locate, hold or buy → add to collection.

**What makes it different:** most vinyl apps catalog a collection. This one answers "where can I get this near me, today?" Online sellers (artist stores, retailer exclusives, Discogs, eBay, Amazon) are a fallback, not the focus.

**Guiding principles**

- A useful free product comes first. No paywalls or ads on core features; monetization is decided after launch.
- Private by default. Profiles, collections and wishlists start as "Only me"; location is used only when needed.
- Honest stock data. Every listing shows how fresh it is, and users can confirm or flag it.
- Open to anyone in the US, but map shops one area at a time and cover each well (Connecticut first), rather than thin coverage everywhere.

**Name:** Binhopper. "Spindle" in the mockups is the old placeholder. Design reference: `design/mockups/` (original light theme plus Night Session dark mode).

## MVP scope

Version 1 ships the core loop plus account settings; everything that depends on heavy usage or extra data sources waits.

| Feature | Release | Why |
| --- | --- | --- |
| Onboarding (ZIP, radius, genres, import offer) | v1 | Gets a user to a useful wishlist in under a minute |
| Search: albums, artists, genre + year | v1 | Entry point to everything |
| Artist page (bio, discography) | v1 | Expected by collectors |
| Album page (tracklist, pressings, listen links) | v1 | Where buying decisions happen |
| Wishlist | v1 | Core loop |
| Nearby stock (ZIP + radius, map + list) | v1 | The differentiator |
| Online sellers fallback | v1 | Covers records no nearby shop has |
| Locate, hold, buy (hand-off to shop) | v1 | Core loop |
| Collection with pressing + condition | v1 | Core loop |
| Discogs import | v1 | Collectors won't start from zero |
| Account settings ("You": one page, five sections) | v1 | Privacy controls, sign-in and account management |
| Light + dark mode | v1 | Already designed; cheap with theme tokens |
| Empty and error states | v1 | Needed the moment real data is involved |
| Stock confirmation ("I saw it here") | v1 | Part of the launch data plan |
| Two-step sign-in | v1.1 | Optional extra protection once there are real accounts to protect |
| Barcode / cover scan | v1.1 | Barcode scan built (Barcode scan rules); cover photo matching not yet |
| Price + distance alerts, notifications inbox | v1.1 | Needs reliable stock data first |
| Holds & orders tracking | v1.1 | v1 hands off to the shop's own process |
| Store profiles + follow + new arrivals | v1.1 | Needs shop participation |
| Profile photo upload | v1.1 | The You mockups show a photo; v1 shipped initials |
| Collection value | v1.2 | Needs marketplace price data |
| Crate-digging route | v1.2 | Builds on alerts + store data |
| Record Store Day mode | v1.2 | Seasonal; time it to an RSD date |
| Sell or trade, shareable profile + gift list | Later | Social features after a user base exists |
| Store portal (inventory upload) | Later | Build when shops ask to be listed |
| Sign in with Apple | Later | Needs a $99/year Apple Developer account; add it with a native iOS app (App Store guideline 4.8) |
| Friends (and the "Friends" privacy option) | Later | Comes with the social features |

## Feature specs

Each v1 feature below lists the rules the build must follow; numbered rules map to the acceptance criteria later in this doc.

### Navigation (app shell)

Mockup: `design/mockups/Navigation.dc.html` (#174).

1. **Main sections:** Search, Wishlist, Nearby and Collection. Each shows an icon and its label, has a target of at least 44 px, and the current section has `aria-current` and shows in the link color (orange; brass in dark) and bold, with no fill, the same in the bottom bar and the sidebar. Search stays current while browsing genres and years, and Nearby on any album's nearby stock.
2. **Bottom bar:** shown only when the window is under 900 px wide *and* at least 480 px tall.
3. **Sidebar:** shown everywhere else, on the left (#239). BINHOPPER and the collapse button are on top, the main sections below, and the account at the bottom.
   - From 1200 px it shows icons and labels. It can be collapsed to icons only, and the choice is remembered per browser. Collapsed, the record mark turns into "Expand sidebar" on hover or keyboard focus; on touch screens it always shows as the expand button.
   - From 900 to 1199 px, and on phones turned sideways, it is always icons only, with no expand button.
   - When labels are hidden, each item keeps its name for screen readers and shows it as a tooltip on hover or focus.
   - The account shows the photo or initials and the username, and opens a menu: You, Settings, Dark mode (a switch; the menu stays open), Sign out. If signing out fails, the menu says so and you stay signed in. Signed out, it is "Sign in", except on the sign-in screens (Sign in, Create account, Check your email, Verify, Forgot password, Reset password): there the space stays empty, without its divider, because the page has its own button (#250).
   - Signed out, Wishlist and Collection open Sign in. That section shows as current there, in the sidebar and the bottom bar, so it's clear why (#250).
4. **Header:** with the bottom bar: BINHOPPER, the search bar, the inbox and You (or, signed out, the Dark mode switch and Sign in; no Sign in on the sign-in screens, #250). With the sidebar: the search bar and the inbox only.
   - Under 600 px the search bar has its own row.
   - From 600 px they share one row.
   - The search bar shows on every page (owner to confirm; the alternative is the Search section only).
5. **Where a page opens:** a new page opens at the top, so its title and any message are in view. Back and Forward return to where you were. Changing something on the same page (a filter, a sort, a tab of You) doesn't move it.

### Messages

Mockup: none; the notice style the pages already use (#248).

1. **Every inline message has a set time:**

   | Kind | Examples | How long it stays |
   | --- | --- | --- |
   | **Green: something worked** | "Hold saved…", "Added … to your collection", "Alert on for …", "You'll get new arrivals from this shop…" after Follow, "… now shows … in nearby stock", "You already reported this today", "Saved" in You | 8 seconds, then it fades |
   | **Red: a one-tap action failed** | Extend a day, Cancel hold, Follow, the wishlist heart, Remove, Sign out, a setting that saves when tapped | 10 seconds, or until the next tap, whichever is first |
   | **Red: a form you're filling in failed** | Add a record, Edit copy, Save hold, Alert me, Onboarding, username and home ZIP, a typed barcode | Until the form is changed or sent again |
   | **It describes the page right now** | "Held until …", "Can't reach Binhopper right now" with Try again, "You already own this pressing", camera blocked, "The last import stopped…" | Until the situation changes |

2. **Shown once:** a message carried over from the page before doesn't come back on reload, Back or Forward. The "Just added" mark in Collection follows the same rule.
3. **Time to read it:** timed messages are announced to screen readers, wait while they're pointed at or have keyboard focus, and have a 44 px close button. With reduced motion they disappear without the fade.

### Onboarding

1. Four steps: location, default radius, favorite genres, then import (scanning arrives with barcode scan in v1.1). Back and Continue on every step; the last step offers "Skip for now." It runs once, right after sign-up: a new email account goes there from its confirmation link, a new Google account straight after Google. Signed-out visitors keep using the ZIP box.
2. Location: "Use my location" asks the device for permission and fills in the nearest ZIP; the coordinates are used for that one lookup and never stored. If permission is denied, the screen says location is off and the ZIP entry still works. A 5-digit US ZIP is required to continue.
3. Default radius options: 10, 25, 50, 100 mi. Default is 25.
4. Genres are optional, multi-select, from a fixed list of 12.
5. Choices are saved to the user's settings and can be changed later in You › Settings.

### Search

One page: a search box, with filters you can show or hide (#256, #276; layouts in `design/mockups/search/`).

1. **Words.** The search box matches artist, album title and label, plus the name people use when Discogs has another ("Led Zeppelin IV" for "Untitled", #353). Every word has to match, in any order, from the start of a word: "fleet mac" finds Fleetwood Mac, "wood" doesn't. Case, accents and apostrophes don't count. "A", "an", "and", "of", "the" and single letters only count when there's nothing else to go by ("The The"). Only the first eight words count (#215). Results appear after 2+ characters, debounced about 300 ms. When the search also names a genre or style, up to three "Browse Shoegaze →" links lead to that genre's or style's albums.
2. **Opening view.** No words and no filters shows popular records in stock within the user's ZIP and radius. When there are none, the page says so and links to change the location.
3. **Filters are hidden until asked for.** "Show filters" opens them beside the results on desktop, and in a sheet from the bottom on phones ("Show 6 albums" closes it). They start hidden on every new visit, and searching doesn't open them.
   - **Genre:** the catalog's top five, then "All genres and styles" for every genre, the picked genres' styles, and a box that suggests matching genres and styles as you type (Enter adds the first). Albums in *any* of the picked genres or styles match, up to 10.
   - **Years:** From and To, with decades as shortcuts. The lists run from the catalog's earliest year to the current year on the user's device, so a new year appears on January 1. Years picked backwards swap; "Any" means no limit on that side.
   - **Show only:** In stock nearby (the user's current ZIP and radius), LP, New, Used.
   - **Highest price:** $20, $30, $50 or $100. **Used condition:** VG, VG+ or NM "or better".
4. **Hiding the filters keeps them on.** The button counts them ("Show filters (5)"), and each one shows above the results with a button to take it off. **Clear all (n)** takes off every filter, genres and years too, and keeps the words and the sort.
5. **Results** sort by Most popular or In stock near me. Matching artists show above the albums. Each album shows title, artist, year, format and a stock line ("3 stores within 25 mi · from $26" or "Nearest copy is 38 mi away"). While new results load, the last ones stay in place with faded covers.
6. **Nothing found** gives one next step: "Clear all filters" when any are on, otherwise check the spelling and "Browse by genre", which opens the filters.
7. **One search API** (#275). `GET /search` takes words, filters and a sort in any combination:
   - **Years:** From and To, both optional and both included, with no longest range. They run from 1900 to next year; From can't be after To.
   - **Highest price:** $20, $30, $50 or $100. A copy at exactly that price counts.
   - **Used condition:** VG, VG+ or NM "or better", in the Goldmine order. New copies still count unless only Used is picked.
   - One copy has to pass every copy filter (LP, New, Used, price, condition); different copies of an album don't add up.
   - No words and no filters → popular records in stock within the ZIP's radius.
   - Older links keep their meaning: a decade is its ten years, a year is that year alone, and "Under $30" is below $30.
8. **Links.** The address holds the words, filters and sort, so Back, Forward and shared links keep them. The old Genre, Year, results and Artists addresses (`/genres`, `/years`, `/browse`, `?type=artists`) open this page with the same picks; the old Genre and Year pages open with the filters showing. A year that hasn't come yet falls back to its decade, and "Under $30" becomes a highest price of $30.

### Artist page

1. Shows photo, genres, origin, and a short bio with "Read full bio." The bio is plain text: names, not Discogs' codes like `[a46481]`; an id nobody can name reads "another artist", "a label", "an album" or "a record" (#355). Only shops can be followed, not artists.
2. Discography is grouped Studio / Live / Compilations, oldest first. Each album shows a "N nearby" or "Not nearby" badge.

### Album page

1. Shows cover, title, artist (links to artist page), year, label, genre tags.
2. "Find in stores" shows the count within the user's radius and the lowest price.
3. Tracklist is split by side (A1, A2… B1…) when the catalog provides vinyl positions.
4. Pressings tab lists every vinyl release of the album. Exclusive variants carry a "Retailer exclusive" or "Artist store exclusive" badge.
5. Listen links: Apple Music opens the album when its page there is known for certain, and a search otherwise. Spotify opens a search, because its terms don't allow storing its links (#351).

### Wishlist

1. Add or remove from any album row or page with the heart. Change is saved immediately. The wishlist belongs to a signed-in account: signed out, the heart asks the user to sign in and saves nothing.
2. An item can target any pressing or a specific one, plus optional max price and minimum condition (Goldmine grades M, NM, VG+, VG, G+, G, P; a sealed "New" copy counts as M).
3. In-stock items show the store count and the nearest store, plus the cheapest when it's a different shop, with a "Find it" button. Out-of-stock items show the nearest copy's distance. Only copies matching the item's pressing, price and condition count.

### Crate-digging route (v1.2)

Mockups: `design/mockups/route/` (#56). Signed in only.

1. **Where it starts:** when at least one wishlist record is in stock in range, Wishlist shows "N records are in stock near you" with **Plan a route** (`/wishlist/route`). The route starts at the center of the ZIP and uses the same saved ZIP and radius as Nearby; both can be changed on the page.
2. **What counts:** copies in stock now that fit the wish (Wishlist rules 2 and 3) at active shops in the radius. A copy reported missing twice in the last 24 hours doesn't count. A copy last updated over 7 days ago counts, but says "May be out of date" and its shop's call link says "Call to confirm". When a shop has several copies that fit, the route shows an up-to-date one before an old one, then the cheapest.
3. **Two routes:** **Fewest stops** visits at most 2 shops, **Most wishlist finds** at most 4 (what a Google Maps link in a phone's browser can carry). Each picks the shops that together have the most wishlist records, then the fewest shops, then the fewest miles. When both visit the same shops, the choice isn't shown.
4. **Order and miles:** stops are in the order with the fewest straight-line miles from the start; the page says the miles are straight lines. The total is the sum of the legs shown. It ends at the last shop.
5. **Each stop** shows the shop, miles from the last stop, today's hours when known (closed shops are marked, not skipped), the records to pick up there with price and condition, and a call link when there's a phone number. A record two stops have is listed once, at the better copy. Discogs copies link their listing with "Data provided by Discogs."
6. **Not on this route** says why each other wishlist record is left out: at another shop in range, reported missing today, or no copy that fits in range.
7. **Start in Maps** opens Google Maps directions from where you are, through every stop in order.
8. **Nothing to plan:** an empty wishlist offers Search. With nothing in range, the page names the nearest copy and offers the smallest radius that reaches it.

### Record Store Day (v1.2)

Mockups: `design/mockups/rsd/` (#57). Works signed out, except your own list.

1. **When:** the page (`/record-store-day`) and a card at the top of Search ("Record Store Day is in 12 days", "Plan your day") show from six weeks before the day until it's over. The rest of the year there's no card, and the page says none is coming up. The card is on Search's opening page only, not over results.
2. **Where it comes from:** two files a person loads each year (`docs/DROP_DAY.md`): the releases, and the shops taking part. The app never fetches the list. Loading again updates it without losing anyone's list.
3. **Releases:** artist, title, format and details, by artist, with "Find a release" by artist or title. Before the list is announced the page says so and points to the shops.
4. **Shops taking part** within the radius, closest first, with only what the shop has told us: door times or "Door time not shared yet", and how many of your picks it expects or "Stock not shared yet". Call and Directions. "Nothing is guaranteed until the day" is always shown with them. With none in range, the nearest one is named with the smallest radius that reaches it.
5. **My list:** signed in, "+ Add" saves a release to your own list, which says which shops near you expect it. It's private to you, in "Download my data", and deleted with the account. Signed out, "+ Add" goes to sign in and comes back.
6. **Drop-day route** (`/record-store-day/route`): up to four shops taking part. First the shops that together expect the most of your picks, then others expecting some, then the closest. Shops expecting your picks are visited first; within each part, in the order with the fewest straight-line miles. Records no stop expects are named. "Start in Maps" works as in the crate-digging route.

### Nearby stock

1. Inputs: ZIP and radius (10 / 25 / 50 / 100 mi). Changing either refreshes the map and list. A new ZIP is used on Enter, or on leaving the field: a phone's number pad has no Enter, only a ✓ that closes it.
2. Distance = straight-line from the ZIP's center point to the store, in miles, rounded to one decimal.
3. Only active stores within the radius appear, sorted by stock freshness tier, then distance. Inactive stores also contribute no stock to search, browse, album or artist summaries.
4. Each store shows name, distance, area, quantity, condition, price and a freshness label.
5. Freshness: Discogs-sourced inventory is hidden at six hours since its last successful sync, even if a user verified it more recently. Manual and user-report stock verified in the last 24 h shows "Verified"; otherwise older than 7 days shows "May be out of date" with "Call to confirm." Two missing reports in 24 h show "Reported missing today". A copy's hold-or-buy page shows the same label and warning. Discogs cards link their individual listing with "Data provided by Discogs."
6. Two or more "not on the shelf" reports in 24 h mark the listing "Reported missing" and drop it to the bottom.
7. No stores in radius → show the nearest copy's distance and offer the smallest radius that reaches it, and online sellers. When the nearest copy is more than 100 mi away, or there isn't one, offer only online sellers. Alerts are set from the wishlist (Alerts and notifications rule 1).
8. Below the store list: "Can't make it? Buy online" with search links for Discogs marketplace, eBay, Amazon and Urban Outfitters. Include the official artist store only when its verified HTTPS URL is configured. No scraped prices or availability claims.
9. Below the stock list, above "Can't make it? Buy online": "Other record shops nearby — no online inventory. Call to check." It lists active shops within the radius that have no Discogs seller account and no listing for this album, sorted by distance, each with name, distance, area, phone (tap to call) and Directions. They never show a price or stock claim, never count toward "N stores have it" or search stock lines, and aren't pinned on the map. When a user reports the album there as on the shelf, the shop moves into the stock list as a user-reported listing under the freshness rules (rule 5).
10. **The Nearby tab** (#258) opens nearby stock for the last album opened on this device: its album page or its nearby stock. Searching without opening an album doesn't count, and neither does scanning a barcode: adding the record, its album page or Compare prices from the scan leave Nearby as it was, until "Find in stores" is tapped.
   - With no album yet, or when that album is no longer in Binhopper, it shows **Record shops near you**: a "Find a record near you" search, ZIP and radius, and up to 50 active shops in the radius, closest first, each opening its shop page. With none in the radius, it says how far the nearest is and offers the smallest radius that reaches it, if one does.
   - The album is remembered in the browser only, never sent to the server, and forgotten on sign-out or account deletion.

11. **Choosing a pin** (#291; mockups `design/mockups/map/`) shows that shop's card: name, distance, area, quantity, condition, price, the freshness line or warning (rule 5), **View shop** and **Directions**. Discogs copies link their listing with "Data provided by Discogs."
   - On computers the card opens above the pin, inside the map. On phones it joins the bottom of the map, so it never covers it.
   - The chosen pin gets a thin white outline and stays the same size; the others are plain. Its card in the list is outlined too.
   - A shop's number in the list is a button that chooses its pin (#337), the same as tapping the pin. The page scrolls to the map when it's off screen, and a pin outside the shown part of the map is brought into view. A shop without a place on the map keeps a plain number. The rest of the card isn't a button: it has its own links.
   - Opening a card moves the keyboard and screen readers to it. Close or Escape goes back to what opened it: the pin, or the number in the list.
   - The nearby map shows only the numbered shop pins and the radius circle: no dot for the ZIP, no lines. Pins that would cover each other are drawn apart; zooming in brings them to their real places.
   - The route maps (Crate-digging route, Record Store Day) work the same way, plus a dot under the pins where the route starts, the route's line, and a short line from a moved pin to its real place: the card shows the stop number, the miles and how many of your records are there.

### Locate, hold, buy

1. Locate: directions in the device's maps app, plus call store.
2. Hold or buy hands off to the shop: its phone number, website or Discogs listing. Once the shop agrees to hold a copy, the collector can note it here (Holds rule 1).
3. After a hand-off, prompt "Got it? Add to collection," which also takes it off the wishlist (Collection rule 6). The prompt shows on that record's page and on the wishlist until the user answers ("add" or "No thanks"), for up to 7 days; it's remembered in the browser only. The copy is added with its pressing, the listing's price and condition, and the shop as "bought at"; an owned pressing asks before adding a second copy.

### Collection

1. **Ways to add:** from Collection, an album page, the wishlist hand-off, or a Discogs import.
   - **Collection › Add a record** opens the add form at a "Which record?" search. It follows the same rules as Search: 2+ characters, a short pause. Picking a result fills in the cover, title and artist.
   - **An album page's Add to collection** opens the same form with that album already chosen.
   - **On the form,** the pencil next to the chosen record brings the search back, so a different record can be picked.
   - **After adding,** you go back to where you started: from Collection, to Collection with the new record marked "Just added"; from an album page, to that album, which then shows "In your collection". A notice confirms the add and links to the new copy to fill in or edit it (#180).
   - Mockup: `design/mockups/AddRecord.dc.html` (#187).
2. Each copy records pressing, media grade and sleeve grade (M, NM, VG+, VG, G+, G, P), price paid, where bought, notes. Only the pressing is required; the rest can be added or changed anytime, and copies without a condition show an "Add condition" nudge in the grid and list.
3. Adding a pressing you already own warns "You already own this pressing" and offers "Add as 2nd copy."
4. Views: grid or list. On phones the list is one row per record (title and condition, then artist and pressing, then the date added) and the whole row opens your copy; from 600 px it's a table. Sort by recently added, artist A–Z, genre, year.
5. The collection belongs to a signed-in account and shows records, artists, wishlist and duplicate counts (a dash until they load, so the sort and view buttons never move, #300), plus what it's worth to you (v1.2, #55):
   - **Estimated value** (mockup `Owned.dc.html`) is on each copy's own page: Discogs' suggested price, in US dollars, for that pressing in the copy's saved media condition, with what you paid. It's asked for when the page opens, never saved, and asked again before it's six hours old. "Data provided by Discogs." links to the release. Only the release's number is sent to Discogs.
   - **When there's no estimate** the card says why: no media condition yet ("Add the media condition below and save to see an estimate."), Discogs has none for that pressing in that condition, or it couldn't be asked ("Couldn't get an estimate right now." with "Try again"). An answer that isn't a price in US dollars counts as couldn't be asked. The page never waits for Discogs' rate limit, and each account can ask 60 times an hour. The card is shown only when the API has `DISCOGS_TOKEN` and `DISCOGS_PRICE_ESTIMATES=true`. It's **off by default** (decided 2026-12-28): Discogs gives price suggestions only to accounts set up to sell.
   - **You paid** on Collection, just above the records, adds up the prices written on your copies and says how many have one ("You paid $312.50 for 12 of 20 records."). There's no total estimated value: that would mean keeping Discogs' prices, or asking about every record on each visit.
   - Only the copy's owner ever sees either one, whatever the collection's privacy setting.
6. Adding a copy, by any route, or changing a copy to another pressing, takes the album off the wishlist when the wish is for any pressing or for that pressing. A wish for a different specific pressing stays, so a user can keep hunting for a particular version.

### Discogs import

1. User connects their Discogs account (OAuth 1.0a; tokens encrypted at rest, removed on disconnect or account deletion) and picks collection, wantlist, or both. The user can disconnect at any time, including during an import, which stops it.
2. Wantlist items go to the wishlist, unless the user already owns that pressing. Collection items keep the pressing only and follow Collection rule 6. Discogs' condition grades and notes are restricted user data under Discogs' API terms and aren't copied; the user adds their own condition afterwards. This stays until Discogs agrees in writing to more (#119).
3. Records already in the app are matched by Discogs release ID and skipped. The summary shows added, wishlisted and skipped counts.
4. The import runs in the worker, through the same 60-per-minute Discogs queue as the catalog and inventory sync; the Import screen shows progress. Releases not in the catalog yet are looked up by the worker and land when found ("being looked up"); ones still unknown after a day are left out and counted. Two copies of a release in the Discogs collection come in as two copies; a pressing the user owned before the import is skipped.
5. **If something goes wrong** (#320), it stays with that import: other people's imports and the catalog lookups carry on. When Discogs can't be reached, the import tries again on the next pass. An answer that can't be read is tried five passes in a row (about 25 minutes); then the import stops, says why on the Import screen, and keeps what came in. Starting it again adds nothing twice.

### Store profiles (v1.1)

1. **Every shop has a page** at `/stores/{id}` (mockup `Store.dc.html`, #53): name, distance from your ZIP, area, and today's hours in your own time when the shop's hours are known ("Open until 9 pm", "Opens at 11 am", "Closed today"), then Follow, Directions and Call, the week's hours, the address and Website. Hours come from OpenStreetMap; a form the app can't read (such as "by appointment") shows as written. Shop names in Nearby stock (the stock list and "Other record shops nearby") link here.
2. **What it stocks:** how many records it has in stock now, its top three genres from that stock, and where the stock comes from ("Stock synced from Discogs" or "Stock from collector reports"). A shop with nothing listed says "No online inventory. Call to check." and makes no price or stock claim (Nearby stock rule 9). Stock follows the Nearby stock rules: inactive shops have no page, and Discogs listings more than six hours old never show.
3. **New arrivals:** records in stock now that first showed up at this shop in the last 14 days, newest first, up to 24, each with cover, title, artist, condition, pressing, price and how long ago; each opens its hold-or-buy page. A shop's first Discogs sync is its starting stock, not new arrivals. A record seen on the shelf again by a collector counts as new. Records on your wishlist are marked "On your wishlist". **Wishlist matches** (signed in): every record in stock there that's on your wishlist, under the wishlist's pressing rule (a wish for any pressing, or for that pressing).
4. **Follow:** signed-in collectors can follow a shop ("Follow" / "Following", a toggle). Tapping Follow says "You'll get new arrivals from this shop in your inbox" (Messages rule 1); the inbox comes with alerts (#51). Signed out, Follow goes to sign in and comes back. Follows are private: no one else can see who follows a shop or which shops you follow. They are in "Download my data" and are deleted with the account.
5. Not yet: a storefront photo and "I'm here: confirm stock" from the mockup. Shops have no photos yet, and stock is confirmed per record (Report stock, I saw it here).

### Alerts and notifications (v1.1)

1. **Alert me** on a wishlist item (mockup `Alert.dc.html`, #51) sets when to hear about it: a max price ($20, $30, $40, $60, $100 or none), a distance from your home ZIP (10, 25, 50, 100 mi or any) and a minimum condition (NM, VG+, VG or any). Price and condition are the wishlist item's own (Wishlist rule 2), so the wishlist's stock line and the alert always agree. The item keeps its pressing rule. "Turn off alert" stops it. An alert needs a home ZIP; without one the page asks for it first.
2. **What notifies:** a copy that matches an alert (Wishlist rule 3, within the alert's distance) and is in stock now notifies once: "Blue is in stock nearby" with shop, distance, price and condition. If the copy was first seen above the alert price and later drops under it, the notification is "Price drop on Blue". A followed shop's new arrivals (Store profiles rule 3) notify once per batch: "Spin Cycle Records: 3 new arrivals", saying how many are on your wishlist. Stock follows the Nearby stock rules (Discogs listings older than six hours never count).
3. **Inbox** (`/inbox`, mockup `Inbox.dc.html`): newest first, unread ones marked, with "Mark all read". Opening one marks it read and goes to the shop (new arrivals) or the album's nearby stock (stock and price). The header shows an unread count, which drops as soon as news is read. Very long album and shop names are cut in titles. Notifications are in-app only for now: no email or push.
4. **Notification settings** (You › Notifications, mockup `NotifySettings.dc.html`): how often (Instantly; Daily digest, held until 6 pm Eastern; Weekly, Sunday 6 pm Eastern; both follow New York time, summer and winter) and which kinds (Wishlist in stock, Price drops, Followed stores, Holds; all on by default; Holds rule 7). Record Store Day comes with v1.2. Quiet hours wait for push notifications.
5. **When:** the app looks for news when you open it or the inbox, at most once a minute, and at once after saving an alert, so alerts don't wait for the background worker (Discogs stock still needs it, #215).
6. Notifications and alert settings are private, are in "Download my data", and are deleted with the account. Inbox entries older than 90 days are removed.

### Holds (v1.1)

Shops aren't in the app, so a hold is the collector's own record of what a shop agreed to by phone (#52). The app keeps the time, reminds them, and turns a pickup into a collection copy. It never tells the shop anything.

1. **I asked them to hold it** on a copy's hold-or-buy page (signed in): pick how long the shop agreed to (1 day, 2 days, 3 days or 1 week; 2 days by default) and save. The hold keeps the album, pressing, shop, price and condition as they were, so it survives the copy selling. One hold per copy, and up to 20 waiting at once. Signed out, the page says shops hold records by phone and offers sign in.
2. **States:** held until its time passes, then expired; picked up and cancelled are final. Expired is worked out from the time, not stored.
3. **Holds page** (`/holds`, from Collection; mockup `Holds.dc.html`): "Waiting for pickup", soonest first, each with cover, title and pressing, shop, price at the counter and condition, "Held until Fri, Dec 18, 6 pm · 1 day 4 hr left" in the collector's own time, then Directions, Call, Extend a day, Cancel (asks first) and "I picked it up". "Past" lists the last 50 others ("Low · hold expired", "Kind of Blue · picked up", with the date); an expired one opens its page, a picked-up one opens the copy. The mockup's online orders aren't built: Binhopper doesn't take orders.
4. **Extend a day** works only while it's held, and up to two weeks from when the hold was made (#249). The button says how many days are left ("Extend a day (3 left)") and goes away when there are none. Past the limit, the API refuses: "A hold can last up to two weeks from when you made it. Ask the shop if you need longer." Holds that were already longer keep their end time.
5. **Hold expired** (`/holds/{id}`, mockup `HoldExpired.dc.html`): "Was held at Second Pressing until Fri, Dec 18, 6 pm". If the shop still lists the copy: "Good news: … still lists it." and **Hold it again** for another 48 hours at the price now (call the shop first); it counts as made then, with its own two weeks. If not: "… no longer lists it. It may have sold." Then "See other shops with it" (Nearby stock) and, for a wishlist record, "Not now, just alert me later" (Alert me).
6. **I picked it up** adds the copy to the collection as "Got it?" does (Locate, hold, buy rule 3; Collection rule 6): its pressing, the held price as price paid, its condition, and the shop as bought at; it leaves the wishlist, and an owned pressing asks before adding a second copy. Picking up after the hold expired still counts.
7. **Reminders** (You › Notifications › Holds, on by default): one inbox notice the day before a hold ends ("Your hold on Blue ends soon", not for holds of a day or less) and one when it has ended ("… has ended", opening its page), each once per end time. They arrive at once even with a digest chosen, because a digest would come too late. Ended holds older than a week don't notify.
8. Holds are private (only their owner sees them), are in "Download my data", and are deleted with the account.

### Barcode scan (v1.1)

1. **Scan a barcode** (`/scan`, from Collection; mockup `Scan.dc.html`, #50, #233). Wherever the browser offers a camera (HTTPS, including iPhone and iPad, Safari, Firefox, Chrome and Android), "Start camera" uses the back camera and reads the barcode on the back sleeve. It asks for a sharp picture (1920 × 1080 where the camera has it) and says "Hold your phone 6 to 8 inches away. The barcode doesn't need to fill the box.", because phones can't focus closer; the whole picture is read, not only the box. The camera stops as soon as it has one, and "Stop camera" stops it any time. Reading happens on the device:
   - **Browsers with their own barcode reader** (Chrome and Edge, Android) use it.
   - **Everywhere else** (Safari on iPhone, iPad and Mac, Firefox, and builds whose reader can't read record barcodes) use an in-page reader: the open-source ZXing compiled to WebAssembly (`barcode-detector`). It's loaded only when "Start camera" is tapped in such a browser, from Binhopper's own site, never a CDN.
   - **The picture never leaves the device;** only the barcode's digits are looked up.
   - **When the camera can't be used,** the page says why and keeps typing available: permission refused ("Allow it in your browser's settings"), the reader didn't load within 20 seconds ("Check your connection and try again"), or no camera at all ("This browser can't use a camera here").
   - **Typing the numbers under the bars** is always offered as a second way. Signed out works too.
2. **Matching:** the barcode's digits (8 to 14) against the pressings' barcodes from the Discogs data, compared as digits only, with a 12-digit UPC and its 13-digit EAN form ("0" + UPC) counted as the same. Bootlegs (Discogs' "Unofficial Release") copy the real record's barcode, so scans leave them out. Up to 10 pressings, and catalog rows past their six-hour freshness never match. When none match, rule 5 asks Discogs.
3. **Match found:** cover, title (to the album page), artist, pressing and label. Signed in: if you own that pressing, "You already own this pressing" with your copy's grades, "View my copy" and "Add as 2nd copy"; otherwise "Not in your collection" (and "· on your wishlist" when it is), "Compare prices" (Nearby stock) and "Add to collection", which opens the add form with this pressing chosen. "Scan another" starts over. Back from any of these shows the same result, without scanning again; it's kept in the tab's memory for that visit only, and dropped on sign-out (#301).
4. **No match** (mockup `ScanNoMatch.dc.html`): "No match for that barcode", why (older pressings often have none), what to try (the catalog number, the artist or title), "Search by text", "Scan another" and "Add it by hand". When Discogs was asked (rule 5), it also says what came of it: "Discogs has no official vinyl for it either.", or "Couldn't check Discogs right now. Try again, or search by text." with "Try again".
5. **Asking Discogs** (#247): when the catalog has no pressing for the barcode, the API searches Discogs for it. Only the barcode's digits are sent.
   - **What it saves:** up to 10 official vinyl releases become albums and pressings, by the same rules as the monthly import. They are API data, so they go stale after six hours and the worker refreshes them. The scan then shows Match found as usual.
   - **Signed in only.** Signed out, a miss offers "Sign in to look it up on Discogs", which comes back to the scan with the barcode. Each account can ask 30 times an hour.
   - **Never makes you wait:** a few seconds at most, and it doesn't wait for Discogs' rate limit.
   - **A miss is remembered for 24 hours,** without who scanned it. Only a real empty answer counts: after a timeout, an outage or a rate limit, the next scan asks again.
   - Without `DISCOGS_TOKEN` on the API, scans check the catalog only.
6. Not yet: **cover photo** matching from the mockup. Recognizing a cover needs an image-matching service, which is a separate decision.

### Account settings ("You")

Mockups: `design/mockups/you/` (#308).

1. Opened from the profile button on every main screen: in the header on phones, in the account menu at the bottom of the sidebar on desktop (Navigation rules 3 and 4).
2. One page with five sections, each in its own card: Profile, Settings, Notifications (Alerts and notifications rule 4), Privacy, Account (#308; tabs before v1.3).
   - Jump links go to each section: a row under the name on phones, a list on the left on computers that stays in view. The one you're looking at is marked.
   - Each section has its own address (`/you/privacy`), so links from before v1.3 still open the right place. Coming Back keeps your place on the page.
   - A message about a setting shows with that setting.
3. Profile: avatar (an uploaded photo, or initials without one; Profile photo rules), username, favorite genres, connected accounts (Discogs in v1; Spotify and Apple Music listen links need no account).
4. Settings: home ZIP, default radius, current-location toggle (off by default), appearance (Light, Dark, Match system; default Match system). A **Dark mode** switch flips between light and dark from anywhere (#309): in the account menu on computers (Navigation rule 3), and at the top of You on phones. It changes this same setting; on Match system it starts from what's showing. If saving to the account fails, the look still changes on this device and a message says so. Signed-out visitors get the switch in the phone header or the sidebar, kept on their device; until they use it they follow their device.
5. Privacy: profile, collection and wishlist each set to Everyone or Only me (default Only me); a Friends option comes with the social features (Later). Export collection (CSV) and download all data.
6. Account: email, sign-in method, password (reset by email), sign out, delete account with confirmation. Signing out goes to Search once the server confirms it; if it fails, you stay on the page, signed in, and it says so right under Sign out. A failed deletion says so right under the delete buttons. Only the latest of the two shows (#299, Messages). Help pages, terms and privacy policy links arrive with the policies before launch.

### Profile photo (v1.1)

Mockups: `You.dc.html` (Photo row) and `DesktopYou.dc.html` (avatar with "Upload photo"). Issue #145.

1. **Upload:** You › Profile shows the avatar with "Upload photo" (or "Change photo" and "Remove photo" once there is one) and "JPEG, PNG or WebP, up to 10 MB. Only you can see it." Choosing a file opens "Position your photo": the photo in a circle, moved by dragging or the arrow keys and zoomed with a slider, then Cancel or Save photo. Saved, it says "Photo saved" and shows at once on You and in the header's You button (which keeps its name for screen readers).
2. **What's accepted:** JPEG, PNG or WebP, judged by the file's contents (not its name), up to 10 MB, at least 64 × 64 pixels and at most 50 megapixels. The app checks type and size before uploading and the API checks everything again. Anything else is refused with the reason, and the old photo stays.
3. **What's kept:** only the chosen square, resized to 512 × 512 and re-encoded as WebP from the pixels alone, so no EXIF (including GPS location), camera details or other metadata survive. Sideways phone photos are turned upright first. The original file isn't kept.
4. **Who sees it:** only you, while signed in; there's no public address for it. Showing it to others waits for shareable profiles (Later).
5. **Remove:** "Remove photo" deletes it at once and the initials return ("Photo removed. Your initials show instead."). The photo is in "Download all my data" (base64) and is deleted with the account.
6. **Storage:** in the database (`profile_photos`), about 20–60 KB each, so it needs no extra service and is included in database backups. Uploads are limited to 20 an hour per account.

## Data model

Thirty-three tables cover v1 to v1.3 in MySQL 8: the twenty-two below, and eleven supporting ones: album\_genres (genres and styles of each album), album\_words and artist\_words (what Search looks up, #215), oauth\_states and rate\_limit\_hits (sign-in), discogs\_accounts, import\_jobs and import\_pending (Discogs import), catalog\_jobs and discogs\_calls (the worker's queue and its call limit), and zip\_codes. Catalog data (artists, albums, pressings) is cached from Discogs, with artist names shown without Discogs' number ("Adele (3)" is Adele, #353); users, stores and stock are the app's own.

| Table | Key fields | Relates to |
| --- | --- | --- |
| users | id, username, email, auth\_provider, email\_verified\_at, google\_sub, password\_hash, home\_zip, default\_radius\_mi, theme, created\_at | settings, wishlist\_items, collection\_items |
| profile\_photos | user\_id, image (512 px WebP, no metadata), content\_type, updated\_at, version | users (1:1) |
| user\_settings | user\_id, use\_current\_location, privacy\_profile, privacy\_collection, privacy\_wishlist, favorite\_genres (JSON), notify\_frequency, notify\_stock, notify\_price, notify\_stores, notify\_holds | users (1:1) |
| artists | id, discogs\_artist\_id, name, bio, image\_url | albums |
| drop\_days | id, day (unique), name | drop\_releases, drop\_shops |
| drop\_releases | id, drop\_day\_id, key, artist, title, format, details | drop\_days, drop\_picks |
| drop\_shops | id, drop\_day\_id, store\_id, doors, expects (release ids; null: hasn't said) | drop\_days, stores |
| drop\_picks | id, user\_id, release\_id, created\_at | users, drop\_releases |
| barcode\_misses | code, checked\_at (Discogs had nothing; kept 24 hours) | — |
| albums (Discogs "master") | id, discogs\_master\_id, artist\_id, title, other\_names (only for Search, #353), apple\_music\_url, apple\_music\_checked\_at (#351), year, cover\_url, tracklist (JSON with side positions) | artists, pressings |
| pressings (Discogs "release") | id, discogs\_release\_id, album\_id, label, catalog\_no, barcode, barcode\_digits, format, variant\_note, exclusive\_to | albums, stock\_listings |
| stores | shop\_key (unique), osm\_id (nullable, unique), active, verified\_at, id, name, address, lat, lng, phone, website, hours, discogs\_seller\_name, source | stock\_listings, stock\_reports |
| stock\_listings | id, store\_id, pressing\_id, price, condition, quantity, source, last\_synced\_at, last\_verified\_at, first\_seen\_at | stores, pressings |
| store\_follows | id, user\_id, store\_id, created\_at, checked\_at (one per user and shop) | users, stores |
| notifications | id, user\_id, kind (stock / price / store / hold), key (unique per user), title, body, link, created\_at, deliver\_at, read\_at | users |
| alert\_listings | id, user\_id, listing\_id, first\_price, notified\_at (a copy an alert has seen) | users, stock\_listings |
| holds | id, user\_id, listing\_id (no key: the copy may sell), store\_id, pressing\_id, price, condition, status (held / picked\_up / cancelled), held\_until, created\_at, closed\_at, copy\_id | users, stores, pressings |
| stock\_reports | id, listing\_id, user\_id, result (present / missing / different\_price), reported\_price, created\_at | stock\_listings, users |
| wishlist\_items | id, user\_id, album\_id, pressing\_id (nullable = any), max\_price, min\_condition, alert\_on, alert\_radius\_mi, created\_at | users, albums, pressings |
| collection\_items | id, user\_id, pressing\_id, media\_grade, sleeve\_grade, price\_paid, bought\_at, notes, added\_at | users, pressings |
| sessions / auth\_tokens | user\_id, token\_hash, expires\_at (auth\_tokens: purpose, used\_at) | users |

Rules: one user can own the same pressing more than once (copy 2, copy 3). ZIP codes resolve to a lat/lng center through a ZIP lookup table loaded once at setup. Genres and styles sit in album\_genres (album\_id, genre, style), indexed on genre, so genre + year browsing stays fast; artist genres are derived from their albums.

## Data sources

Launch data comes from Discogs (catalog and shop inventory), a places API (shop locations) and user reports; there is no live feed from shops in v1.

| Source | Gives us | How | Limits and rules |
| --- | --- | --- | --- |
| [Discogs API](https://www.discogs.com/developers) | Artists, albums, pressings, tracklists, cover art, exclusive variants | Database endpoints, cached in our tables | 60 requests/min authenticated, 25 unauthenticated; images need auth; check the API Terms of Use before caching |
| Discogs seller inventory | What a shop has for sale, price, condition | `GET /users/{username}/inventory` for each shop's Discogs seller account | Paginated; only "For Sale" items visible; we keep a store → seller-name directory by hand |
| Discogs data dumps | Bulk catalog seed | Monthly CC0 dumps loaded into the database | Free to use; reduces API calls |
| Places API (Google Places or similar) | Shop names, addresses, coordinates, hours | Search "record store" in the area being mapped, review results by hand | Pricing and terms per provider; store only what terms allow |
| User stock reports | "On the shelf" / "missing" / "different price"; "I saw it here" at a shop with no online inventory | Report screen on store and stock pages (signed in) | One report per user per listing per day, and at most 30 reports per user per hour. "Different price" updates manual and user-reported listings, never Discogs listings. "I saw it here" asks for the pressing, new or used, and the sticker price, and becomes a user-reported listing |
| Online sellers | Fallback links | Deep links to a search on the seller's site (artist store, retailer, eBay, Amazon) | No stock data or scraping; affiliate links later |
| Spotify / Apple Music | Listen links | Spotify: search link. Apple Music: the album's page, looked up once by a script (#351), or a search link | Link out only; no covers, previews or other data kept |

**Refresh rules**

- Shop inventories from Discogs sync about every 4 hours, staggered in the separate worker. All pages must succeed before replacing a snapshot; missing listings get quantity 0. Only for-sale vinyl with known release IDs and USD prices is shown (v1 prices are USD). Unknown releases wait for a CC0 import. Discogs-sourced inventory is hidden at six hours since sync, regardless of user verification; expired prices, quantities and condition are scrubbed by the worker. Manual and user-reported stock keep the 7-day rule.
- A global request queue keeps total Discogs calls under 60 per minute.
- Catalog data comes from the monthly CC0 data dumps; API lookups (the worker's, and a barcode scan's, Barcode scan rule 5) fill gaps and are refreshed or replaced within 6 hours.
- Freshness labels on listings use `last_verified_at` (user report) first, then `last_synced_at`.

## Tech architecture

A single React app talks to one API; a separate sync worker pulls data from Discogs and the places API so the app never waits on them.

![Architecture: React app → FastAPI API → MySQL, sync worker → Discogs/Places, auth](architecture.png)

The app only calls our API. The sync worker fills the database on a schedule and through a queue that keeps Discogs calls under its rate limit.

**Stack**

- Front end: React + TypeScript, Vite, React Router, a map library (Mapbox GL or Leaflet), theme tokens for light and dark mode. Responsive layouts from one codebase; a PWA install option for phones.
- Backend: Python 3.12+ with FastAPI, Pydantic models for request and response validation, SQLAlchemy 2.0 as the ORM, Alembic for database migrations. FastAPI's built-in /docs page (Swagger) lets you try every endpoint by hand.
- Database: MySQL 8. Store locations are plain `lat` / `lng` columns with a composite index; the nearby search filters by a bounding box in SQL, then checks exact distance in Python (haversine). This works the same in MySQL and in the SQLite test database. A spatial `POINT` column can replace it later if the store count grows a lot.
- Jobs: a scheduled worker using APScheduler, with python3-discogs-client for Discogs calls.
- Email: Resend for verification and password-reset emails, behind one send\_email interface; local development logs emails instead of sending.
- Hosting: one small app server, a managed MySQL database, and static hosting for the front end.

**Main API endpoints**

| Method | Path | Purpose |
| --- | --- | --- |
| POST | /auth/register, /auth/verify, /auth/sign-in, /auth/sign-out, /auth/forgot-password, /auth/reset-password | Email sign-up and sign-in |
| GET | /auth/google/start, /auth/google/callback | Google sign-in |
| GET | /auth/me | Current user or 401 |
| GET | /zips/nearest?lat=&lng= | Nearest ZIP for "Use my location" (nothing stored) |
| GET | /search?q=&type=albums\|artists\|all&genre=&year_from=&year_to=&max_price=&min_condition=&sort= | Search the catalog by words, filters or both (Search rule 7) |
| GET | /browse?genre=&decade=&year=&sort= | Genre + year results |
| GET | /artists/{id} | Artist page with discography |
| GET | /albums/{id} | Album page, tracklist, pressings |
| GET | /albums/{id}/stock?zip=&radius= | Nearby stores with that album, sorted |
| GET | /albums/{id}/online | Online seller links |
| GET, POST | /stock/{listingId}, /stock/{listingId}/reports | Report screen data; "On the shelf" / "missing" / price report |
| GET, POST | /stores/{storeId}/sighting, /stores/{storeId}/sightings | "I saw it here" at a shop with no online inventory |
| GET | /stores?zip=&radius= | Record shops near a ZIP, closest first, up to 50 |
| GET | /stores/{storeId}?zip= | Store profile: hours, stock summary, new arrivals, wishlist matches, following |
| POST, DELETE | /me/follows/{storeId} | Follow or unfollow a shop |
| POST | /me/wishlist/{itemId}/alert | Alert me: on/off, max price, distance, minimum condition |
| GET | /me/notifications, /me/notifications/unread | Inbox; the header's unread count (both look for news first) |
| POST | /me/notifications/{id}/read, /me/notifications/read | Mark one or all read |
| GET, POST | /me/holds | Holds waiting and past; note a hold on a listed copy |
| GET | /me/holds/{id}, /me/holds/count | One hold; how many are waiting (Collection's link) |
| POST | /me/holds/{id}/extend, /again, /cancel, /picked-up | Extend a day; hold an expired one again; cancel; picked up (adds the copy) |
| GET | /barcode/{code} | Pressings with this barcode, with what you own and want of them |
| GET | /me/wishlist/route?zip=&radius= | Crate-digging route: both routes, what's left out, or the nearest copy |
| GET, POST, PATCH, DELETE | /me/wishlist | Read, add, change, remove wishlist items (GET /me/wishlist/albums: hearted album ids) |
| GET | /drop-day, /drop-day/plan?zip=&radius=, /drop-day/route?zip=&radius= | Record Store Day: is one coming up; releases, shops taking part and your list; the route |
| POST, DELETE | /me/drop-day/picks/{release_id} | Add to or remove from your Record Store Day list |
| GET | /me/collection/{id}/value | Discogs' price suggestion for one of your copies; never saved |
| GET, POST, PATCH, DELETE | /me/collection | Manage collection copies (POST answers 409 for an owned pressing unless `another_copy`; GET /me/collection/owned?album_id= for the album page) |
| GET, POST | /me/import/discogs | Import status; start a Discogs import (run by the worker) |
| GET | /discogs/connect, /discogs/callback | Connect a Discogs account (OAuth) |
| DELETE | /me/discogs | Disconnect Discogs (removes the stored tokens) |
| GET | /listings/{id} | One copy at one shop, for the hold-or-buy page |
| POST | /me/collection/from-listing | "Got it? Add to collection" (adds the copy, removes the album from the wishlist) |
| GET, PATCH | /me/settings | ZIP, radius, theme, privacy, genres |
| PUT, GET, DELETE | /me/photo | Upload (body is the image; x, y, size choose the square), see or remove your own profile photo |
| GET | /me/export, /me/data | Collection CSV; all your data as JSON |
| DELETE | /me | Delete account and all data |

## Privacy, security and compliance

Everything a user stores starts private, and the app collects only what the core loop needs.

- **Private by default:** profile, collection and wishlist are "Only me" until the user changes them. What someone paid and their collection's value are never shown to others.
- **Location:** device location is off by default and requested only when the user taps "Use my location." The server stores the home ZIP, not GPS history.
- **Account deletion in the app:** a privacy feature: anyone can delete their account from You › Account. Deleting removes the user row and all wishlist, collection, report, session, settings and profile photo data. Anonymized stock reports may be kept for listing accuracy.
- **Data export:** collection as CSV, plus a full data download (including the profile photo).
- **Sign-in:** Google or email + password in v1; Sign in with Apple waits for a native iOS app, and optional two-step sign-in comes in v1.1. Email sign-ups confirm their address by a link before the first sign-in. Passwords are hashed with Argon2id. Sessions use an HttpOnly, SameSite=Lax cookie set through the app's own origin; sign-in, sign-up and reset are rate-limited, and responses never reveal whether an email has an account. Verification and password-reset emails are sent through Resend.
- **Connected accounts:** Discogs, Spotify and Apple Music use OAuth; tokens are encrypted at rest and removed on disconnect.
- **Lists in the browser:** to open quickly, the last Wishlist and Collection shown stay in the tab's memory (never in browser storage) and are dropped on sign-out or account deletion.
- **Transport and secrets:** HTTPS everywhere; API keys only on the server, never in the React bundle.
- **Monitoring:** Better Stack uptime monitors, a worker heartbeat, and the server's warnings and errors. Access logs and visitor IPs aren't shipped, and monitoring tokens live only in server environment variables.
- **Abuse limits:** rate-limit stock reports per user, and search per IP address (search works signed out), to protect data quality and the Discogs quota.
- **Policies:** a Privacy Policy (`/privacy`) and Terms of Use (`/terms`), readable signed out and linked from every page's footer, You › Account, and the sign-up and sign-in screens ("By continuing, you confirm you're 18 or older and agree to…"). Binhopper is for adults (18+) in the US; the terms follow Connecticut law. The pages describe what the code stores and shares, so a change to either goes in the same PR. The contact address is `binhopper.app@gmail.com`, Binhopper's own inbox; it moves to an address on the domain in v1.1.

## Acceptance criteria and test plan

The riskiest logic is the radius math, stock freshness and duplicate handling, so those get the most tests; each criterion below is written to become an automated test.

| ID | Feature | Given / When / Then | Test level |
| --- | --- | --- | --- |
| AC-01 | Nearby stock | Given ZIP 10011 and radius 25, when stock loads, then only stores ≤ 25.0 mi appear, closest first within each freshness tier | Unit + API |
| AC-02 | Nearby stock | Given a store at exactly 25.0 mi, when radius is 25, then it is included | Unit |
| AC-03 | Nearby stock | Given no stores within 10 mi, when radius is 10, then the empty state shows the nearest copy's distance and offers the smallest radius that reaches it ("Try 25 mi" for a copy 20 mi away, "Try 100 mi" for 75.9 mi); past 100 mi, or with no copy at all, it offers no radius, only online sellers | API + Unit + E2E |
| AC-04 | Nearby stock | Given an invalid ZIP (e.g. 4 digits or unknown), when submitted, then an inline error shows and no request is sent | Unit + E2E |
| AC-45 | Nearby stock | Given an album was opened on this device, when Nearby is tapped, then it opens nearby stock for that album by its real name, and Nearby shows as current; a search alone doesn't change it, and neither does scanning a record and adding it to the collection | Unit + E2E |
| AC-46 | Nearby stock | Given no album was opened yet, or it no longer exists, when Nearby is tapped, then active shops within the ZIP's radius show, closest first, each opening its shop page | API + Unit + E2E |
| AC-47 | Search | Given words, filters (genre, years, stock nearby, LP, New, Used, highest price, used condition) or both, when the search API is asked, then only albums matching all of them return, in the picked order; with neither, popular records in stock nearby return | API |
| AC-48 | Search | Given the Search page, when it opens or a search is typed, then the filters are hidden and results (or popular records nearby) show; when "Show filters" is pressed, they open beside the results on desktop or in a sheet on phones, and neither the title nor the button moves | Unit + E2E |
| AC-49 | Search | Given filters are on, when they're hidden, then they still apply, are counted on the button, and each can be taken off alone; when "Clear all (n)" is pressed, every filter goes, genres and years too, and the words stay; years never go past the current one | Unit + E2E |
| AC-50 | Search | Given words that match artists, then they show above the albums; given nothing found, then the page offers one next step | Unit + E2E |
| AC-51 | Search | Given an old Genre, Year, results or Artists link, when it's opened, then the Search page opens with the same picks and Back works | Unit + E2E |
| AC-52 | Crate-digging route | Given wishlist records in stock nearby, when a route is planned, then Fewest stops visits at most 2 shops and Most wishlist finds at most 4, each with the most records those limits allow, then the fewest shops and miles; the choice is hidden when both are the same | API + Unit + E2E |
| AC-53 | Crate-digging route | Given a route, then its stops are in the order with the fewest miles, the legs add up to the total, each stop lists its records with price and condition, records left out say why, and Start in Maps carries every stop in order | API + Unit + E2E |
| AC-54 | Crate-digging route | Given copies that are sold, expired, reported missing today, at a closed-down shop, or don't fit the wish's pressing, price or condition, then none is on the route; old stock is marked | API |
| AC-55 | Crate-digging route | Given an empty wishlist, or nothing in range, then the page says so and offers Search, or the smallest radius that reaches the nearest copy | API + Unit + E2E |
| AC-56 | Crate-digging route | Given the server fails, the ZIP is unknown, answers arrive late or out of order, or you're signed out, then the page says what to do next and never shows a route for a different ZIP, radius or wishlist | Unit + E2E |
| AC-57 | Collection value | Given a copy with a media condition, when its owner opens it, then it shows Discogs' suggested price in US dollars for that pressing in that condition, credited and linked; it's never saved, never older than six hours, and anyone else gets 404 | API + Unit + E2E |
| AC-58 | Collection value | Given no media condition, no suggestion, a slow or failing Discogs, an answer that isn't a price in US dollars, or estimates switched off (the default), then no amount is shown, the page says why (or leaves the card out) and the rest of it works | API + Unit + E2E |
| AC-59 | Collection value | Given copies with a price paid, then Collection shows their total and how many copies it covers, counting only your own, and shows nothing when none has a price | API + Unit + E2E |
| AC-60 | Record Store Day | Given a loaded day, then the card and page show from six weeks before until the day is over across the US, count calendar days, and otherwise show nothing | API + Unit + E2E |
| AC-61 | Record Store Day | Given releases and shops taking part, then releases can be found by artist or title, shops in range show closest first with only what they've told us, and a list that isn't out, no shop in range, an unknown ZIP or a failing server each say what to do next | API + Unit + E2E |
| AC-62 | Record Store Day | Given a signed-in user, when they add or remove a release, then it's saved to their own private list, put back with a message if saving fails, included in their data download and deleted with the account; signed out, it asks them to sign in | API + Unit + E2E |
| AC-63 | Record Store Day | Given shops taking part in range, then the route visits at most four: the ones expecting the most picks first, then the closest | API + Unit + E2E |
| AC-64 | Record Store Day | Given the yearly files, when they're loaded again, then lists are kept, and a mistake or a release that's on someone's list changes nothing and says where | API |
| AC-05 | Freshness | Given a listing last synced 8 days ago and never verified, when shown, then it carries the "May be out of date" warning | Unit |
| AC-06 | Freshness | Given 2 "missing" reports in 24 h, when the list loads, then that listing shows "Reported missing" and sorts last | Unit + API |
| AC-07 | Stock reports | Given a user already reported a listing today, when they report again, then the API returns 429 and the UI says they already reported | API |
| AC-08 | Wishlist | Given an album, when the heart is tapped twice, then it is added then removed, and a reload shows the final state | E2E |
| AC-09 | Collection | Given a user owns pressing X, when they add X again, then the duplicate warning shows and "Add as 2nd copy" creates copy 2 | Unit + E2E |
| AC-10 | Hand-off | Given an item bought through a store hand-off, when "Add to collection" is confirmed, then it leaves the wishlist and appears in the collection | E2E |
| AC-11 | Discogs import | Given 3 releases already in the collection, when importing a Discogs collection containing them, then the summary counts them as skipped and no duplicates are created | API |
| AC-12 | Search | Given 1 character typed, then no request is sent; given 2+, then results load once typing pauses | Unit |
| AC-13 | Privacy | Given a new account, then profile, collection and wishlist are all "Only me" and another user's request for them returns 404 | API |
| AC-14 | Settings | Given appearance "Match system" and a phone in dark mode, when the app opens, then the dark theme shows | E2E |
| AC-15 | Account | Given a confirmed delete, then the user's data is gone and sign-in with the old credentials fails | API + E2E |
| AC-16 | Rate limit | Given 100 sync jobs queued, when the worker runs, then Discogs calls never exceed 60 in any 60-second window | Integration |
| AC-17 | Nearby stock | Given an active shop with no Discogs seller 12 mi from the ZIP and radius 25, when stock loads, then it appears under "Other record shops nearby" with call and directions, without a price, sorted by distance, and is not counted in the stock list | API + Unit + E2E |
| AC-18 | Stock reports | Given a shop listed under "Other record shops nearby", when a signed-in user reports the album there as on the shelf, then the shop moves into the stock list as a user report labelled "Verified" for 24 h, then under the 7-day rule | API + E2E |
| AC-19 | Account | Given a new email sign-up, when the emailed link is opened, then the account is verified and signed in; the same link fails a second time, and a link older than 24 h fails | API + E2E |
| AC-20 | Account | Given an unknown email or a wrong password, then sign-in, sign-up, forgot-password and resend-verification respond identically (same status and body) | API |
| AC-21 | Account | Given a password reset, then all the user's other sessions end and the reset link works once, within 1 h | API + E2E |
| AC-22 | Store profiles | Given a shop's listings, then New arrivals shows only records in stock now that first showed up in the last 14 days, newest first, never a Discogs listing more than six hours old, and never a shop's starting stock from its first Discogs sync | API + E2E |
| AC-23 | Store profiles | Given a signed-in collector, when they follow a shop, then it stays followed after a reload, only they can see it, and it is in their data download and deleted with their account | API + E2E |
| AC-24 | Store profiles | Given wishlist items for any pressing, this pressing and another pressing, then Wishlist matches lists only records the wishlist rule allows | API |
| AC-25 | Alerts | Given an alert with a price, distance and condition, then only a copy in stock that meets all three and the wishlist's pressing rule notifies, once | API + E2E |
| AC-26 | Alerts | Given a copy first seen above the alert price, when its price drops under it, then the notification says "Price drop" | API |
| AC-27 | Alerts | Given a followed shop, when records first show up there, then one notification tells how many and how many are on the wishlist, once | API |
| AC-28 | Alerts | Given notification settings, then turned-off kinds never notify, and Daily digest and Weekly hold news until their time | API + E2E |
| AC-29 | Holds | Given a copy listed now, when the collector notes a hold for 1 day to 1 week, then it shows as waiting with its time left, and as expired once the time passes; a copy that isn't listed can't be held, and one copy has one hold | API + E2E |
| AC-30 | Holds | Extend adds a day only while held and up to two weeks from when the hold was made, and says how many days are left; Hold it again works only once expired and while the shop still lists the copy, for 48 hours at the price now; Cancel closes it | API + E2E |
| AC-31 | Holds | When the collector picks it up, even late, then the copy joins the collection with the held price, condition and shop, leaves the wishlist, and a second copy of an owned pressing asks first | API + E2E |
| AC-32 | Holds | A reminder the day before a hold ends and a notice when it has ended arrive once each, at once even with a digest, never for a hold of a day or less, and never when Holds notifications are off | API + E2E |
| AC-33 | Barcode scan | Given a barcode read by the camera or typed, written with spaces or dashes, as UPC or EAN, then its pressings show, with whether you own that pressing (and its grades) or have it on your wishlist, and Add to collection opens with that pressing chosen | API + E2E |
| AC-34 | Barcode scan | Given a barcode no pressing has, then "No match for that barcode" offers text search; fewer than 8 or more than 14 digits is refused before any lookup | API + E2E |
| AC-42 | Barcode scan | Given a barcode only Discogs has, when a signed-in user scans or types it, then its vinyl pressings are saved to the catalog and shown as Match found, and can be added; signed out, "Sign in to look it up on Discogs" comes back to the same barcode | API + Unit + E2E |
| AC-43 | Barcode scan | Given a barcode Discogs has no official vinyl for, then "No match" says so, and Discogs isn't asked about it again for 24 hours | API + Unit |
| AC-44 | Barcode scan | Given Discogs is slow, failing or out of calls, then the scan answers within seconds with "Couldn't check Discogs right now" and Try again, and the failure isn't remembered as a miss | API + Unit + E2E |
| AC-35 | Profile photo | Given a JPEG, PNG or WebP photo, when it is chosen, positioned in the circle and saved, then the kept square shows on You and on the account button (header or sidebar), also after a reload; changing it shows the new one at once | API + Unit + E2E |
| AC-36 | Profile photo | Given another file type, a file over 10 MB, an empty, broken, tiny (under 64 px) or over-50-megapixel picture, or crop numbers outside 0–1, then it is refused with the reason and any existing photo is unchanged | API + Unit + E2E |
| AC-37 | Profile photo | Given a photo carrying EXIF location and camera details, when it is saved, then the stored photo has no EXIF, XMP or other metadata | API |
| AC-38 | Profile photo | Given a saved photo, when "Remove photo" is chosen then the initials return; the photo is in "Download all my data", deleted with the account, and no one else (or signed out) can load it | API + Unit + E2E |
| AC-39 | Barcode scan | Given a browser with a camera, with or without its own barcode reader (Chrome and Android; Safari, iPhone and Firefox), when "Start camera" sees a record's barcode, then it is read on the device and its pressings show. The browser's own reader is used where it reads EAN/UPC; otherwise the in-page reader loads from Binhopper's own site | Unit + E2E (Chromium, WebKit, Firefox) |
| AC-40 | Barcode scan | Given camera permission refused, the in-page reader failing or timing out, no camera API, or nothing readable in view, then the page says what happened (or keeps looking, sending nothing), turns the camera off when it can't read, and typing still finds the record | Unit + E2E (Chromium, WebKit, Firefox) |
| AC-41 | Messages | Given an inline message, when it says something worked it leaves after 8 seconds; when a one-tap action failed, after 10 seconds or at the next tap; a form's error stays until the form changes. A timed message waits while pointed at or focused, closes with ×, and isn't shown again after a reload | Unit + E2E |

**Test approach**

- Unit: distance and radius math, freshness rules, duplicate detection, ZIP validation (pytest; Vitest for React).
- API: every endpoint's happy path, auth, privacy and error codes, against a seeded test database.
- End-to-end: Playwright on mobile (390 px) and desktop (1440 px) widths, light and dark themes, covering the core loop: search → wishlist → nearby → hand-off → collection.
- Discogs and Places are mocked in all automated tests; one nightly smoke test hits the real Discogs API.
- Accessibility: automated checks (axe) in the Playwright run; 44 px touch targets and 4.5:1 text contrast, as in the mockups.
- CI: lint, unit and API tests, frontend build, and E2E (Playwright at 390 px and 1440 px, API mocked) on every pull request and on pushes to develop, staging and main.

## Open decisions and next steps

All launch decisions are made (details and sources in `docs/decisions/launch.md`). v1 went live as a soft launch on 2026-12-14 at `binhopper.vercel.app`; the owner decided against a custom domain for now (#215).

**Open decisions**

- [ ] Backend language: decided, Python (FastAPI) with MySQL 8
- [x] Coverage: available US-wide; shop mapping starts in Connecticut (central ZIP 06037, Berlin) and expands region by region, New York next
- [ ] Name: decided, Binhopper. Hosting uses the default Vercel and Railway addresses (`binhopper.vercel.app`); no custom domain for now (owner, 2026-12-14). Run a USPTO search before the public launch
- [x] Places provider: none at launch. Shops are hand-mapped from OpenStreetMap and Foursquare Open Source Places and stored as manual; Google Places rules out non-Google maps and permanent storage
- [x] Discogs terms: API content may not be shown more than 6 hours behind Discogs; catalog comes from the CC0 monthly dumps; shop inventory is restricted data; cover images are shown from Discogs' URLs, not re-hosted; show both required notices (see `docs/decisions/launch.md`)

**Next steps**

1. Settle the decisions above.
2. Map 20–40 record shops in Connecticut and find which sell on Discogs.
3. Show the clickable mockups to about 5 collectors and note where they hesitate.
4. Set up the repo: React front end, chosen backend, MySQL 8, CI running the tests above.
5. Build in this order: catalog import and search → album page → nearby stock → wishlist → collection → account settings → Discogs import.
6. Private beta with a handful of Connecticut collectors, then launch US-wide with Connecticut shops mapped.
