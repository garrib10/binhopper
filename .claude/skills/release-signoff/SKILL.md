---
name: release-signoff
description: Fill in the Release sign-off issue for a develop → staging promotion. Gathers the CI, Deploy and Staging system run URLs, checks they all point at the same commit, lists what's new and the known issues, and leaves manual checks and go/no-go to the owner. Use when asked to "do the sign-off", "fill in the release issue", or after merging a Promote PR.
argument-hint: "<promotion PR number> [sign-off issue number to update]"
---

# Release sign-off

Fill in `.github/ISSUE_TEMPLATE/release-signoff.md` for one `develop → staging` promotion,
following `docs/BRANCHING.md › Releasing` and `docs/TESTING.md › Staging sign-off`.

Arguments: `$ARGUMENTS`. The first is the promotion PR number. The second, if given, is an
existing sign-off issue to update instead of opening a new one. If no PR number is given,
use the most recently merged PR titled `Promote develop → staging`.

## Hard rules

- **Never tick a manual smoke box, and never fill in the Go / no-go decision.** Those are the
  owner's. Leave them `[ ]` and `Decision: **Pending**`. You may add notes under a manual item
  saying what automated tests already cover it (e.g. "AC-13 covered by …"), but still unticked.
- Tick an automated-evidence box only when you have the run URL **and** it concluded `success`.
  Otherwise leave it unticked and write what you saw (failed, in progress, missing).
- Never run the staging system suite, or any test, against production.
- Don't merge anything or promote to `main`. This skill only writes the issue.
- Show the finished draft to the owner and get a yes before creating or editing the issue.

## Steps

1. **The promotion.** Get the PR: `gh pr view <N> --json number,title,state,mergeCommit,mergedAt,baseRefName,headRefName,url,body`.
   Confirm it is `develop → staging` and merged. Record the staging merge commit SHA (short
   form) and the date. If it isn't merged yet, stop and say so.

2. **What's in it.** List the PRs it promoted:
   `gh pr view <N> --json commits --jq '.commits[].messageHeadline'` and pick out the
   `Merge pull request #…` lines (skip Dependabot bumps unless they are major versions).
   Also check whether it touched `backend/migrations/` (`gh pr diff <N> --name-only`) and
   whether it touched `backend/` at all.

3. **Automated evidence.** Find the runs for the staging merge SHA:
   - CI: `gh run list --workflow CI --branch staging --json databaseId,headSha,conclusion,url,status`
     (also link the promotion PR's own CI run from `gh pr checks <N>`).
   - Deploy: `gh run list --workflow Deploy --json displayTitle,conclusion,url,status`; its
     title is `Deploy staging@<sha>`. Match the SHA.
   - Staging system: `gh run list --workflow "Staging system" --json headSha,conclusion,url,displayTitle,createdAt`;
     it is triggered by Deploy, so match it to the Deploy run by time and title.
   - **Frontend-only promotion:** if the promotion changed nothing under `backend/`, the API
     keeps reporting the last commit that touched `backend/` (see #177). Find that SHA with
     `git log -1 --format=%h origin/staging -- backend/` and say so, rather than marking a
     mismatch.
   - If a run failed and a later re-run or fix passed, link both, as earlier sign-offs do.

4. **Earlier sign-off.** Find the most recent previous sign-off issue
   (`gh issue list --search "Release sign-off in:title" --state all --limit 5`). If it is
   still open or has unticked items, carry those over in a "Still to check from #…" section
   and note "Replaces #…".

5. **New in this promotion.** One unticked checkbox per promoted PR that changes what a user
   sees: **bold short name (#PR):** what to look at on staging, in plain words, taken from that
   PR's description. These are for the owner to tick.

6. **Known issues.** Start from the previous sign-off's list. Drop any whose issue is now
   closed. Add open issues labelled `bug`, and anything the PRs' descriptions say is deferred.
   Link each one.

7. **Draft.** Write the filled-in template to `signoff-draft.md` (don't commit it). Keep the
   template's sections and order; add "New in this promotion" and "Still to check" after
   Automated evidence, as earlier sign-offs do. Title: `Release sign-off: develop → staging, <YYYY-MM-DD> (#<PR>)`.

8. **Check with the owner.** Show a short summary: the SHA, which automated checks are green,
   anything that doesn't line up, and how many manual items are waiting. Ask whether to create
   the issue (or update the one given).

9. **Publish** (only after a yes): `gh issue create --title "…" --label release --body-file signoff-draft.md`,
   or `gh issue edit <issue> --body-file signoff-draft.md`. Give back the issue link, then
   delete `signoff-draft.md`.

## For a staging → main sign-off

Same steps, with the `staging → main` PR. Also leave unticked, for the owner: "Go is recorded
before staging → main is merged" and "Production rollout plan and compatible rollback/backup
are identified". Point to `docs/DEPLOY.md` for the rollback steps rather than writing new ones.
