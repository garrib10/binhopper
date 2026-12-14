---
name: dependabot-triage
description: Go through Binhopper's open Dependabot pull requests - check CI and dependency review, sort safe minor/patch bumps from risky major bumps, read release notes for the majors, and merge only what the owner approves. Use when asked to "clean up Dependabot", "triage dependency PRs", or "merge the bumps".
---

# Dependabot triage

Dependabot opens PRs into `develop` weekly (npm and pip) and monthly (GitHub Actions).
Rules are in `.github/dependabot.yml`; `Dependency review` fails a PR that adds a known
high or critical vulnerability.

## Hard rules

- **Don't merge anything until the owner says yes** to the list in step 4.
- Never merge a PR whose CI or `dependency-review` check is failing or still running.
- Never merge `@playwright/test` 1.65.x (Firefox crash, see the comment in `dependabot.yml`).
- Don't loosen a test, a lint rule or the dependency config to get a bump through.
- Only Dependabot PRs into `develop`. Leave everything else alone.

## 1. List them

```bash
gh pr list --author app/dependabot --base develop --json number,title,labels,createdAt,mergeable,url
```
For each, get the checks (`gh pr checks <N>`) and the version change from the title or body.

## 2. Sort each PR into one bucket

- **Ready:** minor or patch (including the `npm-minor-and-patch` and `python-minor-and-patch`
  groups), all checks green, no conflicts.
- **Needs rebase:** conflicts or out of date. Comment `@dependabot rebase` on it (after the
  owner's yes) and come back later.
- **Failing:** a check failed. Open the failed job log (`gh run view <run-id> --log-failed`)
  and say in one line whether it's the bump's fault or a flaky/unrelated failure.
- **Major:** a major version (e.g. jsdom 30 → 31), or the `react` / `vite` groups, which take
  majors on purpose. Go to step 3.
- **Superseded:** an older PR for the same package or group as a newer one. Suggest closing it.

## 3. For each major bump

- Read the package's release notes or changelog for every major between the old and new
  versions (WebFetch the GitHub releases page or the CHANGELOG).
- Search the repo for how Binhopper uses it (`grep -rn "<package>" frontend/ backend/`, plus
  config files such as `vite.config.ts`, `vitest` setup, `playwright*.config.ts`).
- List the breaking changes that touch that usage. If none do and CI is green, it can move to
  Ready. Otherwise check out the branch (`gh pr checkout <N>`), run the affected tests
  (`npm test`, `npm run build`, `npm run e2e`, or `pytest`), and say what would need changing.
- **Playwright:** a bump also needs the Docker image tag changed in `.github/workflows/ci.yml`
  (visual job) and `frontend/scripts/visual-docker.sh`, or the visual tests will fail. Push
  that change to the Dependabot branch only with the owner's yes.
- **`@types/node`:** majors are ignored on purpose (they follow the Node version CI uses).

## 4. Report and ask

Show a short table: PR, package, old → new, bucket, and a one-line reason. Then ask which to
merge, and whether to close the superseded ones and comment rebase on the conflicted ones.

## 5. Do what was approved

- Merge one at a time, newest group last, with `gh pr merge <N> --merge`. After each merge,
  the next PR may need a rebase; let Dependabot do it rather than resolving it by hand.
- Close superseded PRs with a short comment naming the PR that replaces them.
- Report what was merged, closed and left open, and why. The merged bumps go out with the
  next `develop → staging` promotion and its sign-off.
