---
name: mockup-polish
description: Check one Binhopper screen against its design mockup at phone and desktop size in light and dark mode, then fix what doesn't match - spacing, sizes, copy, tokens, 44 px touch targets, contrast, layout jumps. Use for UI polish issues ("looks too big on small phones", "doesn't match the mockup", the v1.1 UI audit) or when asked to "polish" or "audit" a screen.
argument-hint: "<screen name or issue number>"
---

# Polish a screen against its mockup

Target: `$ARGUMENTS` (a screen such as "Wishlist", or a polish issue number such as 182).
Everything in `CLAUDE.md` applies. This is for small visual fixes; a new feature or new
behavior goes through `/ship-issue` instead.

## 1. Find what "right" looks like

- If given an issue, read it: `gh issue view <N> --comments`. Note the exact complaint and
  any device sizes it names.
- Find the screen's mockup in `design/mockups/` from the index in `design/README.md`
  (dark and desktop variants exist for some screens: `Dark*.dc.html`, `Desktop*.dc.html`).
  Mockups don't render in a browser; read their inline styles for sizes, spacing, font,
  weight, case and copy. "Spindle" in them means Binhopper.
- Find the React screen and its components in `frontend/src/` (shared ones in
  `frontend/src/components/`).

## 2. Look at the app as it is now

Take screenshots with a short Playwright script (not committed) against `npm run dev`,
using the fake API from `frontend/test/fake-api.ts` the way `frontend/visual/screens.spec.ts`
does, so the data is fictional and stable. Capture:

- widths **390** and **1440** (add **360** for "small phones" complaints, e.g. iPhone SE / Galaxy A)
- `page.emulateMedia({ colorScheme: 'light' })` and `'dark'`
- the screen's empty, loading and error states if it has them

Compare each shot with the mockup and list every difference: size, spacing, alignment,
wrapping, truncation, font/case, copy, color role, focus ring, and any jump between the
placeholder and the loaded page.

## 3. Check the house rules on the screen

- Colors only via `var(--color-…)` from `frontend/src/styles/tokens.css`. Search the files you
  touch for `#`, `rgb(` and `hsl(` color literals and replace them with the token for that role.
- Every control is at least **44 × 44 px** (measure with `boundingBox()`), and text contrast is
  at least **4.5:1** in both themes. Run the screen's axe check in `frontend/e2e/a11y.spec.ts`.
- Real `<button>`, `<a href>`, `<label>` + `<input>`; visible keyboard focus.
- No layout jump or "Loading…" flash on a return visit (`frontend/e2e/no-jumps.spec.ts`).

## 4. Before changing anything, sort the list

- **Clear mismatches with the mockup or the rules above:** fix them.
- **Anything where the mockup and the issue disagree, the mockup is silent, or a fix would
  change copy, layout or behavior beyond the complaint:** list them and ask the owner. Don't
  decide product or design questions alone.

## 5. Fix

- Branch from `develop` as `fix/<short-name>`.
- Fix in the shared component when the problem is there (e.g. a button style used on many
  screens), and check the other screens that use it.
- Prefer layout that adapts (wrapping, `min()`/`clamp()`, flex) over one-off breakpoints.

## 6. Prove it

- Re-take the same screenshots and compare before/after.
- Add or update a test for what was wrong: a Playwright check at 390 and 1440 px (size,
  wrapping, no overlap) or a Vitest component test. Name the issue (`// #182`) or AC id.
- Run `npm test`, `npm run build` and `npm run e2e` in `frontend/`.
- If screenshots changed on purpose and Docker is available, run `npm run visual:docker`,
  then `npm run visual:update`, and list the changed baselines in the PR.

## 7. PR into develop

Use the PR template. Put before/after screenshots (390 and 1440, light and dark) in the
description, write `Closes #<N>`, tick only the checks you actually ran, and list anything
you asked the owner about and what they decided.
