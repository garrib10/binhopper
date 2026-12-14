---
name: ship-issue
description: Take one Binhopper GitHub issue from the board to a pull request into develop - read the spec, acceptance criteria and mockup, branch, build with tokens and real controls, add tests named with AC ids, run the checks, update the TESTING.md map and open the PR with the template filled in. Use when asked to "work on #123", "ship this issue", or "do the next v1.1 item".
argument-hint: "<issue number>"
---

# Ship an issue

Build issue `#$ARGUMENTS` end to end and open a PR into `develop`. Everything in
`CLAUDE.md` applies; this skill is the order to do it in.

## 1. Understand it before touching code

- Read the issue and its comments: `gh issue view $ARGUMENTS --comments`. If it is a
  sub-issue, read its parent version issue too (`gh api repos/garrib10/binhopper/issues/$ARGUMENTS/parent`)
  to see what release it belongs to and what else is in flight.
- Find the matching section in `docs/SPEC.md` and the acceptance criteria (AC-xx) it touches.
- Find the mockup in `design/mockups/` using the screen index in `design/README.md`. Read it
  for layout, copy and behavior (the brand name there is the old "Spindle").
- Look at the closest existing screen, component and tests, and reuse them.

**Ask the owner before building** if any of these are true, and list the exact questions:
- the issue leaves a product choice open (behavior, copy, what's in or out of scope)
- the issue, the spec and the mockup disagree, or the code disagrees with the spec
  (CLAUDE.md: ask before changing either)
- it needs a new acceptance criterion that SPEC.md doesn't have yet
- it needs a new outside service, a new secret, or a database change that drops data

Otherwise, write a short plan (files to change, ACs covered, tests to add) and carry on.

## 2. Branch

```bash
git switch develop && git pull
git switch -c feature/<short-name>   # new thing; fix/… for a bug; chore/… for tooling
```
The Labeler adds the type label from this prefix, so pick it carefully.

## 3. Build

- Colors only from `var(--color-…)` in `frontend/src/styles/tokens.css`; map mockup hex values
  to tokens by name and role. Never a hard-coded color.
- Archivo condensed uppercase headings, Inter body, 44 px touch targets, 4.5:1 contrast.
- Real `<button>`, `<a href>`, `<label>` + `<input>`. No click handlers on divs.
- Reuse or extend shared components instead of copying inline styles.
- New user data defaults to private ("Only me"). Validate input on the backend.
- No "Loading…" flash or layout jump on return visits (see the `no-jumps` tests).
- Changed a model → `alembic revision --autogenerate -m "…"`, read the migration, commit it.
- Changed an API model → `python -m scripts.export_openapi` to regenerate `frontend/src/api-types.ts`.

## 4. Tests, named with the AC id

- API rules → pytest in `backend/tests/` with `# AC-xx`.
- UI behavior → Vitest next to the component with `// AC-xx`.
- Core flows → Playwright in `frontend/e2e/` at 390 px and 1440 px. Mock Discogs and Places;
  never call real APIs from tests.
- Add or update the row in `docs/TESTING.md › Acceptance criteria map`.
- If there's no AC for a polish fix, name the issue (`// #182`) instead.

## 5. Run the checks

```bash
cd backend && pytest
cd frontend && npm test && npm run build && npm run e2e
```
If the UI changed and Docker is available, also `npm run visual:docker`. If the change is
intended, run `npm run visual:update` and say in the PR which screenshots changed.
Fix failures. Don't skip or loosen a test to get green; if a test looks wrong, ask.

## 6. Open the PR into develop

- Commit in small steps with clear messages; push with `git push -u origin <branch>`.
- `gh pr create --base develop` with a body that follows `.github/pull_request_template.md`:
  - **What and why** + `Closes #$ARGUMENTS`
  - **Spec:** the ACs covered and the mockup file matched
  - **Testing:** tick only what you actually ran and saw pass. Leave "UI checked at 390/1440",
    "light and dark" and "Manually tested" unticked unless you really checked them, and say
    what the owner should click through.
  - **Security and privacy:** tick only after checking each item in the diff.
- Report back: PR link, what changed, what the owner still needs to check by hand, and any
  follow-up issue worth opening (don't open it without asking).
