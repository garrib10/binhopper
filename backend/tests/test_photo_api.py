"""Profile photo upload (#145; SPEC.md › Account settings rule 3; AC-35 to AC-38)."""

import base64
import io
import json

import pytest
from PIL import Image
from sqlalchemy import func, select

from app import mailer
from app.models import ProfilePhoto, User
from app.photos import MAX_UPLOAD_BYTES
from tests.helpers import link_token

URL = "/api/me/photo"


def picture(fmt="JPEG", size=(400, 300), color=(200, 40, 30), mode="RGB", **save) -> bytes:
    out = io.BytesIO()
    Image.new(mode, size, color).save(out, format=fmt, **save)
    return out.getvalue()


def halves(size=(400, 200)) -> bytes:
    """Left half red, right half blue: shows which square was kept."""
    image = Image.new("RGB", size, (220, 0, 0))
    image.paste((0, 0, 220), (size[0] // 2, 0, size[0], size[1]))
    out = io.BytesIO()
    image.save(out, format="PNG")
    return out.getvalue()


def put(client, data: bytes, content_type="image/jpeg", **crop):
    return client.put(URL, content=data, headers={"Content-Type": content_type}, params=crop)


def stored(client) -> Image.Image:
    response = client.get(URL)
    assert response.status_code == 200
    return Image.open(io.BytesIO(response.content))


# --- Positive ----------------------------------------------------------------------------------

@pytest.mark.parametrize("fmt, content_type", [("JPEG", "image/jpeg"), ("PNG", "image/png"), ("WEBP", "image/webp")])
def test_AC_35_upload_each_accepted_format_and_see_it(client, sign_in, fmt, content_type):
    sign_in()
    response = put(client, picture(fmt), content_type)
    assert response.status_code == 200
    version = response.json()["photo"]
    assert isinstance(version, int)
    # Settings and the signed-in account both say there's a photo, so the header can show it.
    assert client.get("/api/me/settings").json()["photo"] == version
    assert client.get("/api/auth/me").json()["photo"] == version
    image_response = client.get(URL)
    assert image_response.headers["content-type"] == "image/webp"
    assert image_response.headers["cache-control"].startswith("private")
    image = Image.open(io.BytesIO(image_response.content))
    assert (image.format, image.size) == ("WEBP", (512, 512))


def test_AC_35_no_photo_by_default(client, sign_in):
    sign_in()
    assert client.get("/api/me/settings").json()["photo"] is None
    assert client.get("/api/auth/me").json()["photo"] is None
    assert client.get(URL).status_code == 404


def test_AC_35_the_crop_keeps_the_chosen_square(client, sign_in):
    sign_in()
    # 400 × 200: the shorter side is 200, so size=1 is a 200 px square. x=0.5 starts at the blue half.
    assert put(client, halves(), "image/png", x=0.5, y=0, size=1).status_code == 200
    assert stored(client).convert("RGB").getpixel((256, 256))[2] > 150  # blue
    assert put(client, halves(), "image/png", x=0, y=0, size=1).status_code == 200
    assert stored(client).convert("RGB").getpixel((256, 256))[0] > 150  # red


def test_AC_35_without_a_crop_the_middle_square_is_kept(client, sign_in):
    sign_in()
    image = Image.new("RGB", (600, 200), (220, 0, 0))
    image.paste((0, 200, 0), (200, 0, 400, 200))  # green middle third
    out = io.BytesIO()
    image.save(out, format="PNG")
    assert put(client, out.getvalue(), "image/png").status_code == 200
    pixel = stored(client).convert("RGB")
    assert pixel.getpixel((10, 256))[1] > 150 and pixel.getpixel((500, 256))[1] > 150


def test_AC_35_a_crop_past_the_edge_is_pulled_back_inside(client, sign_in):
    sign_in()
    # x=0.9 would run off the right edge; the square slides left to fit, staying blue.
    assert put(client, halves(), "image/png", x=0.9, y=0.5, size=1).status_code == 200
    assert stored(client).convert("RGB").getpixel((256, 256))[2] > 150


def test_AC_35_replacing_changes_the_photo_and_its_version(client, sign_in):
    sign_in()
    first = put(client, picture(color=(200, 40, 30))).json()["photo"]
    second = put(client, picture(color=(30, 40, 200))).json()["photo"]
    assert second > first  # same second, still a new URL
    assert stored(client).convert("RGB").getpixel((256, 256))[2] > 150


def test_AC_35_transparent_png_keeps_its_transparency(client, sign_in):
    sign_in()
    assert put(client, picture("PNG", mode="RGBA", color=(0, 0, 0, 0)), "image/png").status_code == 200
    assert stored(client).getpixel((10, 10))[3] == 0


def test_AC_35_sideways_phone_photos_are_turned_upright(client, sign_in):
    sign_in()
    image = Image.new("RGB", (300, 200), (200, 0, 0))
    exif = Image.Exif()
    exif[0x0112] = 6  # "rotate 90° clockwise to view"
    out = io.BytesIO()
    image.save(out, format="JPEG", exif=exif)
    # Upright it's 200 × 300, so the square is the full width: the crop isn't refused or squashed.
    assert put(client, out.getvalue()).status_code == 200


def test_AC_37_location_and_other_metadata_are_removed(client, sign_in):
    sign_in()
    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"  # camera make
    exif[0x8825] = {1: "N", 2: (41.0, 45.0, 30.0), 3: "W", 4: (72.0, 41.0, 10.0)}  # GPS
    out = io.BytesIO()
    Image.new("RGB", (300, 300), (10, 120, 60)).save(out, format="JPEG", exif=exif)
    raw = out.getvalue()
    assert b"PhoneMaker" in raw  # the upload really carried it
    assert put(client, raw).status_code == 200
    data = client.get(URL).content
    assert b"PhoneMaker" not in data and b"Exif" not in data and b"XMP" not in data
    image = Image.open(io.BytesIO(data))
    assert not image.getexif() and "icc_profile" not in image.info


def test_AC_38_remove_brings_back_the_initials(client, sign_in):
    sign_in()
    put(client, picture())
    assert client.delete(URL).status_code == 204
    assert client.get(URL).status_code == 404
    assert client.get("/api/me/settings").json()["photo"] is None
    assert client.get("/api/auth/me").json()["photo"] is None
    assert client.delete(URL).status_code == 204  # removing again is harmless


def test_AC_38_the_photo_is_in_download_all_my_data(client, sign_in):
    sign_in()
    assert json.loads(client.get("/api/me/data").text)["profile_photo"] is None
    put(client, picture())
    photo = json.loads(client.get("/api/me/data").text)["profile_photo"]
    assert photo["content_type"] == "image/webp"
    assert base64.b64decode(photo["base64"]) == client.get(URL).content


def test_AC_38_deleting_the_account_deletes_the_photo(client, session):
    client.headers["X-Binhopper-CSRF"] = "1"
    credentials = {"email": "leaving@example.com", "password": "spin-the-b-side"}
    client.post("/api/auth/register", json=credentials)
    client.post("/api/auth/verify", json={"token": link_token(mailer.outbox[-1])})
    assert put(client, picture()).status_code == 200
    assert client.delete("/api/me").status_code == 204
    assert session.scalar(select(func.count()).select_from(ProfilePhoto)) == 0
    assert session.scalar(select(func.count()).select_from(User)) == 0


def test_AC_38_each_person_only_sees_their_own_photo(client, sign_in):
    sign_in("first@example.com")
    put(client, picture(color=(200, 40, 30)))
    sign_in("second@example.com")
    assert client.get(URL).status_code == 404  # not the first person's
    assert client.get("/api/me/settings").json()["photo"] is None


# --- Negative ----------------------------------------------------------------------------------

def test_AC_38_signed_out_can_not_upload_see_or_remove(client):
    client.headers["X-Binhopper-CSRF"] = "1"
    assert put(client, picture()).status_code == 401
    assert client.get(URL).status_code == 401
    assert client.delete(URL).status_code == 401


def test_upload_without_the_csrf_header_is_refused(client, sign_in):
    sign_in()
    del client.headers["X-Binhopper-CSRF"]
    assert put(client, picture()).status_code == 403


@pytest.mark.parametrize("content_type", ["image/gif", "image/heic", "application/pdf", "text/plain", ""])
def test_AC_36_other_types_are_refused(client, sign_in, content_type):
    sign_in()
    response = put(client, picture(), content_type)
    assert response.status_code == 415
    assert "JPEG, PNG or WebP" in response.json()["detail"]


@pytest.mark.parametrize("data, content_type", [
    (b"definitely not a photo", "image/jpeg"),
    (picture("GIF"), "image/png"),  # a GIF claiming to be a PNG
    (b"%PDF-1.7\n" + b"0" * 500, "image/webp"),
    (picture()[:200], "image/jpeg"),  # cut off part way
], ids=["text", "gif-as-png", "pdf-as-webp", "truncated"])
def test_AC_36_a_file_that_isnt_really_a_photo_is_refused(client, sign_in, data, content_type):
    sign_in()
    response = put(client, data, content_type)
    assert response.status_code == 422
    assert "isn't a photo we can use" in response.json()["detail"]


def test_AC_36_over_10_mb_is_refused_and_the_old_photo_stays(client, sign_in):
    sign_in()
    version = put(client, picture()).json()["photo"]
    response = put(client, b"\xff" * (MAX_UPLOAD_BYTES + 1))
    assert response.status_code == 413
    assert "over 10 MB" in response.json()["detail"]
    assert client.get("/api/me/settings").json()["photo"] == version


def test_AC_36_an_empty_file_is_refused(client, sign_in):
    sign_in()
    response = put(client, b"")
    assert response.status_code == 422
    assert "empty" in response.json()["detail"]


def test_AC_36_a_tiny_photo_is_refused(client, sign_in):
    sign_in()
    response = put(client, picture(size=(40, 40)))
    assert response.status_code == 422
    assert "too small" in response.json()["detail"]


def test_AC_36_a_decompression_bomb_is_refused(client, sign_in):
    sign_in()
    # Tiny file, huge picture: 10 000 × 10 000 PNG of one color compresses to a few KB.
    data = picture("PNG", size=(10_000, 10_000), color=0, mode="L", optimize=True)
    assert len(data) < MAX_UPLOAD_BYTES
    response = put(client, data, "image/png")
    assert response.status_code == 422
    assert "too large" in response.json()["detail"]


@pytest.mark.parametrize("crop", [{"x": -0.1}, {"y": 1.5}, {"size": 0}, {"size": 2}, {"x": "left"}])
def test_AC_36_crop_numbers_out_of_range_are_refused(client, sign_in, crop):
    sign_in()
    assert put(client, picture(), **crop).status_code == 422
    assert client.get(URL).status_code == 404  # nothing saved


def test_uploads_are_rate_limited(client, sign_in):
    sign_in()
    small = picture(size=(80, 80))
    for _ in range(20):
        assert put(client, small).status_code == 200
    response = put(client, small)
    assert response.status_code == 429
    assert "Retry-After" in response.headers


def test_AC_36_a_photo_sent_without_its_size_still_stops_at_10_mb(client, sign_in):  # #305
    sign_in()
    put(client, picture())

    def pieces():
        for _ in range(MAX_UPLOAD_BYTES // 1_000_000 + 2):
            yield b"x" * 1_000_000
    response = client.put(URL, content=pieces(), headers={"Content-Type": "image/jpeg"})
    assert response.status_code == 413 and "over 10 MB" in response.json()["detail"]
    assert client.get(URL).status_code == 200  # the old photo stays


def test_AC_35_two_first_uploads_at_once_keep_one_photo(client, sign_in, session, monkeypatch):  # #305
    sign_in()
    put(client, picture(color=(200, 0, 0)))
    real, missed = session.get, []

    def not_there_yet(model, key, **kwargs):  # what the slower upload sees: no photo yet
        if model is ProfilePhoto and not missed:
            missed.append(True)
            session.expunge(real(model, key))
            return None
        return real(model, key, **kwargs)
    monkeypatch.setattr(session, "get", not_there_yet)
    assert put(client, picture(color=(0, 0, 200))).status_code == 200
    assert missed and session.scalar(select(func.count()).select_from(ProfilePhoto)) == 1
    red, _, blue = stored(client).convert("RGB").getpixel((50, 50))
    assert blue > red  # the later one
