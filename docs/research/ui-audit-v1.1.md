# v1.1 UI audit (#180)

Walked 2026-12-14 against `design/mockups/`, with the app on mocked data (`test/fake-api.ts`).

- **Screens (28):** Search (empty, results, Browse, a genre + year), Artist, Album, Nearby stock, Record, Wishlist, Collection, Add to collection, Your copy, Import, the four You tabs, Onboarding, both report forms, Sign in, Create account, Forgot password, Privacy, Terms, the signed-out Wishlist and Album, and Not found.
- **Sizes:** 344, 390, 768, 1024 and 1440 px, light and dark.

**Status:**

- ✅ means fixed: Q1–Q9 in the PR that added this file (#218); Q10–Q14, B1 and B2 in the owner's picks PR (2026-12-15).
- B3 is filed for v1.2 as #223. B4 was #174.

Dark mode matched light on every screen. No contrast, token or color problems turned up.

## Quick fixes

| # | Screen | Finding | Fix | Status |
|---|---|---|---|---|
| Q1 | Search, desktop | **Known item.** The title, tabs and filters made one heavy left column. The results floated beside it, and nothing lined up with the centered footer. | The title moves over the results, level with the tabs, as in `DesktopSearch.dc.html`. Filters become plain checkbox rows instead of stacked cards. Browse puts its title in the same spot, so switching tabs still never moves the page. | ✅ |
| Q2 | Search, phones | The five filter chips wrapped onto three rows at 344 px and pushed the results down. | Chips sit on one row that scrolls sideways. | ✅ |
| Q3 | Search | Showed "1 RESULTS". | Now reads "1 result" / "2 results". | ✅ |
| Q4 | Browse (Genre & year), desktop | Genre buttons sat two-across in a narrow column with an empty right side. At 768 px they used only half the width. | Four-across on desktop. Full width on tablets. | ✅ |
| Q5 | You (Profile, Settings, Privacy) | **Owner item.** "Saved" messages stayed until you switched tabs. | Confirmations clear after 5 s and are still announced once (`role="status"`). Errors stay until the next try. | ✅ |
| Q6 | You › Account (and every two-column page) | **Owner item.** The footer looked off-center at full desktop width. It was centered on the page, but the content column above it isn't. | A full-width rule above the footer marks it as the page's footer, not the column's. | ✅ |
| Q7 | Sign in, Create account, Reset password | **Owner item.** The password field used a "Show" / "Hide" text button. | Eye / eye-slash icon inside the field. It keeps "Show password" / "Hide password" as its name and `aria-pressed`, and stays a 44 px target. | ✅ |
| Q8 | Collection, phones | Sort labels split mid-word ("Artist A–" / "Z" at 390 px, "Recently / added" at 344 px). The three stat cards wrapped to 2 + 1 at 344 px. | Sort labels stay on one line; at 344 px the row scrolls. Stats stay three-across, as in `Collection.dc.html`. | ✅ |
| Q9 | Nearby stock, 344 px | "Call to confirm" wrapped inside its button. | Button labels never wrap. A button that doesn't fit moves to its own row. | ✅ |
| Q10 | Collection, 344 px | "Import from Discogs" and "Add a record" stack on two rows under the title. | `Collection.dc.html` uses a round "+" button by the title and an Import banner above the grid. Adopt that layout on phones. | ✅ |
| Q11 | Add to collection, Your copy | The seven grade buttons (M … P) wrap 5 + 2 at 344 px and 6 + 1 at 390 px. | Make them `flex: 1` in one row of 7 (each ≥ 44 px wide fits at 344 px), or 4 + 3 on purpose. | ✅ |
| Q12 | Add to collection, 344 px | "ADD TO COLLECTION" fills the full width next to the cover, so the second line touches the right edge. | Shrink the display heading one step below 360 px, or drop the cover to its own row. | ✅ |
| Q13 | Nearby stock, 344 px | Section headings wrap ("OTHER RECORD SHOPS / NEARBY", "CAN'T MAKE IT? BUY / ONLINE"). | Slightly smaller section titles below 360 px, or shorter copy ("Other shops nearby"). | ✅ |
| Q14 | All pages, desktop | The header logo starts 10 px left of the page content (20 px vs 32 px side padding). | Give the header the same 32 px side padding at desktop widths. This changes every desktop screenshot, so do it as its own PR. | ✅ |

## Bigger changes (owner decision first)

| # | Screen | Finding | Options |
|---|---|---|---|
| B1 ✅ | Any page opened from a per-deployment Vercel address | **Owner item.** Sign-in, reset and saves show a bare "Forbidden", because the API accepts changes only from the app's own address. | (a) A banner: "You're on a preview address. Use binhopper.vercel.app." That needs a new public build variable for the real address, set per Vercel environment. (b) Redirect production per-deployment hosts to the real address in `proxy.ts`. This doesn't help PR previews. Recommended: (a). It's small and covers previews too. **Done** without a build variable: the API says its own address (`GET /api/app-address`), and the app compares. |
| B2 ✅ | Add to collection | **Owner item.** After **Add to collection** the app stays on the new copy's edit page with an "Added…" notice. | (a) Go to Collection with the new record highlighted. (b) Go back to the album with "In your collection". (c) Stay, and add a clear **Done**. Recommended: (b). Most adds start from an album, and it matches the wishlist heart. **Done** as back to where you started: album → (b), Collection → (a). |
| B3 → #223 | Search, desktop | The mockup's left column also has Genre and Decade filters and a Sort menu. The app has these only in Browse. | Part of the v1.1 search work, if wanted. Needs API filters for genre and decade on plain search. |
| B4 ✅ | Header (all pages) | Tracked separately as #174 (header and bottom bar). | — |

## Checked and fine

- **Album, Artist, Record, Onboarding, report forms, the auth pages, Privacy and Terms:** they match their mockups at every width. The signed-out Wishlist and Album correctly send you to sign in.
- **Wishlist:** the "Find it" size is fixed in #217 (#182).
- **Keyboard focus:** the two owner items (header search button, ZIP card) were fixed for v1.
