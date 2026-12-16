"""What's switched on in a deployed Binhopper, from the outside (#215).

Reads only public endpoints through the app's own address (the Vercel proxy), the same
way a visitor's browser does. No keys, no database access, nothing printed that isn't
already public. Use it after changing Railway variables or turning on the worker:

    python -m scripts.check_production https://binhopper.vercel.app
    python -m scripts.check_production https://binhopper.vercel.app --expect google discogs_import

Without --expect, features that are off are reported but don't fail the run. With it,
each named feature must be on. The exit code is 0 when everything required passes.
"""

import argparse
import sys
from dataclasses import dataclass
from urllib.parse import parse_qs, urlparse

import httpx

FEATURES = ("google", "discogs_import")
NEXT_STEP = {
    "google": "set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the API (DEPLOY.md › After the soft launch, step 1)",
    "discogs_import": "set DISCOGS_CONSUMER_KEY, DISCOGS_CONSUMER_SECRET and TOKEN_ENCRYPTION_KEY on the API and "
                      "worker (step 3)",
}


@dataclass
class Result:
    name: str
    ok: bool | None  # None: off, and not required
    detail: str


def check(app_url: str, expect: tuple[str, ...] = (), client: httpx.Client | None = None) -> list[Result]:
    app_url = app_url.rstrip("/")
    http = client or httpx.Client(timeout=30)
    results: list[Result] = []

    def get(path: str) -> httpx.Response | None:
        try:
            return http.get(app_url + path, follow_redirects=False)
        except httpx.HTTPError as exc:
            results.append(Result(path, False, f"no answer ({type(exc).__name__}); the API may be waking up, "
                                               "try again in a minute"))
            return None

    health = get("/api/health")
    if health is None:
        return results
    if health.status_code != 200:
        results.append(Result("API", False, f"/api/health answered {health.status_code}"))
        return results
    commit = str(health.json().get("commit", "?"))[:7]
    results.append(Result("API", True, f"up, commit {commit}"))

    db = get("/api/health/db")
    if db is not None:
        results.append(Result("Database", db.status_code == 200,
                              "answers" if db.status_code == 200 else f"/api/health/db answered {db.status_code}"))

    providers = get("/api/auth/providers")
    on = providers.json() if providers is not None and providers.status_code == 200 else {}
    for feature in FEATURES:
        label = {"google": "Google sign-in", "discogs_import": "Discogs import"}[feature]
        if feature not in on:
            results.append(Result(label, False if feature in expect else None,
                                  "the API doesn't report it yet; it will once #215 is deployed"))
        elif on[feature]:
            results.append(Result(label, True, "on"))
        else:
            results.append(Result(label, False if feature in expect else None, f"to turn it on, {NEXT_STEP[feature]}"))

    if on.get("google"):
        results.append(google_redirect(app_url, get("/api/auth/google/start")))
    return results


def google_redirect(app_url: str, start: httpx.Response | None) -> Result:
    """Google sends people back to redirect_uri, so it must be this app's own callback."""
    name = "Google callback"
    if start is None or start.status_code != 302:
        return Result(name, False, "/api/auth/google/start didn't redirect to Google")
    query = parse_qs(urlparse(start.headers.get("location", "")).query)
    sent = (query.get("redirect_uri") or [""])[0]
    wanted = f"{app_url}/api/auth/google/callback"
    if sent != wanted:
        return Result(name, False, f"redirect_uri is {sent or 'missing'}, expected {wanted}: check PUBLIC_APP_URL")
    return Result(name, True, f"{wanted} (it must also be listed in the Google OAuth client)")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("app_url", help="the app's public address, e.g. https://binhopper.vercel.app")
    parser.add_argument("--expect", nargs="*", default=[], choices=FEATURES,
                        help="features that must be on")
    args = parser.parse_args(argv)
    results = check(args.app_url, tuple(args.expect))
    for r in results:
        mark = {True: "ok  ", False: "FAIL", None: "off "}[r.ok]
        print(f"{mark}  {r.name}: {r.detail}")
    return 1 if any(r.ok is False for r in results) else 0


if __name__ == "__main__":
    sys.exit(main())
