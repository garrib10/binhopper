---
name: version-status
description: Report where Binhopper stands - progress on each version issue and its sub-issues, what's waiting to be promoted develop → staging → main, open PRs and sign-offs, and issues missing labels or a version. Read-only. Use when asked "where are we", "what's left for v1.1", "weekly status", or "what should I work on next".
---

# Version status

A read-only report from GitHub and git. The board (GitHub Projects) mirrors the repo's
issues: each version is an issue labelled `version`, and its work items are sub-issues.
**Change nothing:** no labels, no comments, no issues. Suggest changes and let the owner decide.

## 1. Gather

```bash
# Versions and their sub-issues
gh issue list --label version --state open --json number,title
gh api repos/garrib10/binhopper/issues/<N>/sub_issues --jq '.[] | "#\(.number) \(.state) \(.title) [\(.labels|map(.name)|join(","))]"'

# Pull requests
gh pr list --state open --json number,title,baseRefName,headRefName,author,isDraft,createdAt,url

# Sign-offs
gh issue list --search "Release sign-off in:title" --state open --json number,title,url

# Everything open, to find strays
gh issue list --state open --limit 200 --json number,title,labels
```

Waiting to ship (fetch the branches first: `git fetch origin develop staging main`):
```bash
git log --oneline --merges origin/staging..origin/develop   # merged, not yet on staging
git log --oneline --merges origin/main..origin/staging      # on staging, not yet in production
```

## 2. Report

Keep it short and in this order:

1. **Each open version:** done / total sub-issues, then the open ones by title with number.
   Call out a version that's one or two items from done.
2. **Waiting to ship:** PRs merged into `develop` but not on `staging`, and on `staging` but not
   on `main`. Say whether a promotion looks due.
3. **Open PRs:** yours by age, then Dependabot as a count (suggest `/dependabot-triage` if
   there are any). Flag drafts and anything older than two weeks.
4. **Sign-offs:** any open sign-off issue and how many of its boxes are still unticked.
5. **Housekeeping:** open issues with no labels, and issues that aren't a sub-issue of any
   version (suggest which version fits, as a question). Issues labelled `version` are parents,
   not strays.
6. **Suggested next three:** the smallest open items that finish a version or unblock a
   release, each with the skill to use (`/ship-issue`, `/mockup-polish`, `/release-signoff`).

End by asking whether the owner wants any housekeeping suggestion applied. Apply nothing
without a yes.
