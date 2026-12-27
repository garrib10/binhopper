"""#215 production check: reads public endpoints only. All HTTP mocked."""

import httpx

from scripts.check_production import check, main

APP = "https://app.example"


def fake(google=True, discogs=False, db_status=200, redirect=f"{APP}/api/auth/google/callback",
         providers_body=None):
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/api/health":
            return httpx.Response(200, json={"status": "ok", "commit": "abcdef1234"})
        if path == "/api/health/db":
            return httpx.Response(db_status, json={})
        if path == "/api/auth/providers":
            return httpx.Response(200, json=providers_body if providers_body is not None
                                  else {"google": google, "discogs_import": discogs})
        if path == "/api/auth/google/start":
            location = httpx.URL("https://accounts.google.com/o/oauth2/v2/auth",
                                 params={"redirect_uri": redirect, "state": "s"})
            return httpx.Response(302, headers={"location": str(location)})
        return httpx.Response(404)
    return httpx.Client(transport=httpx.MockTransport(handler))


def by_name(results):
    return {r.name: r for r in results}


def test_everything_on_passes():
    results = by_name(check(APP + "/", ("google", "discogs_import"), fake(discogs=True)))
    assert results["API"].ok and "abcdef1" in results["API"].detail
    assert results["Database"].ok
    assert results["Google sign-in"].ok and results["Discogs import"].ok
    assert results["Google callback"].ok


def test_off_features_are_reported_not_failed_unless_expected():
    results = by_name(check(APP, (), fake(google=False)))
    assert results["Google sign-in"].ok is None and "GOOGLE_CLIENT_ID" in results["Google sign-in"].detail
    assert results["Discogs import"].ok is None
    assert "Google callback" not in results
    assert by_name(check(APP, ("discogs_import",), fake()))["Discogs import"].ok is False


def test_wrong_redirect_uri_points_at_public_app_url():
    result = by_name(check(APP, (), fake(redirect="https://other.example/api/auth/google/callback")))
    assert result["Google callback"].ok is False and "PUBLIC_APP_URL" in result["Google callback"].detail


def test_database_down_and_older_api_fail():
    results = by_name(check(APP, (), fake(db_status=503, providers_body={"google": False})))
    assert results["Database"].ok is False
    assert results["Discogs import"].ok is None and "#215" in results["Discogs import"].detail
    older = by_name(check(APP, ("discogs_import",), fake(providers_body={"google": False})))
    assert older["Discogs import"].ok is False


def test_unreachable_app_fails_without_a_traceback():
    def down(request):
        raise httpx.ConnectError("refused")
    results = check(APP, (), httpx.Client(transport=httpx.MockTransport(down)))
    assert len(results) == 1 and results[0].ok is False and "waking up" in results[0].detail


def test_exit_code(monkeypatch, capsys):
    client = fake()
    monkeypatch.setattr("scripts.check_production.httpx.Client", lambda **_: client)
    assert main([APP]) == 0
    assert main([APP, "--expect", "discogs_import"]) == 1
    assert "FAIL  Discogs import" in capsys.readouterr().out
