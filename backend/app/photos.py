"""Profile photos (Account settings rule 3; #145): check, crop and re-encode an upload.

Only JPEG, PNG and WebP are accepted, judged by the file's contents rather than its name
or Content-Type. The result is a square WebP re-encoded from the pixels alone, so EXIF
(including GPS location), comments and any other metadata are dropped.
"""

import io
import warnings
from dataclasses import dataclass

from PIL import Image, ImageOps

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # phone photos are usually 2–6 MB
MAX_PIXELS = 50_000_000  # past this Pillow treats a file as a decompression bomb
MIN_SIDE = 64  # smaller than this can't fill the avatar
OUTPUT_SIDE = 512  # the largest avatar is 72 px; 512 stays sharp on 3x screens and when zoomed
FORMATS = {"JPEG", "PNG", "WEBP"}


class PhotoError(ValueError):
    """The upload can't be used; the message is shown to the collector."""


@dataclass(frozen=True)
class Crop:
    """The square to keep: x and y are its top-left corner as fractions of the photo's width
    and height, size its side as a fraction of the photo's shorter side."""

    x: float = 0.0
    y: float = 0.0
    size: float = 1.0


def process(data: bytes, crop: Crop | None = None) -> bytes:
    if len(data) > MAX_UPLOAD_BYTES:
        raise PhotoError("That photo is over 10 MB. Choose a smaller one.")
    if not data:
        raise PhotoError("That file is empty. Choose a JPEG, PNG or WebP photo.")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            previous, Image.MAX_IMAGE_PIXELS = Image.MAX_IMAGE_PIXELS, MAX_PIXELS
            try:
                image = Image.open(io.BytesIO(data), formats=sorted(FORMATS))
                image.load()  # decode now, so a broken file fails here
            finally:
                Image.MAX_IMAGE_PIXELS = previous
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise PhotoError("That photo is too large. Choose one under 50 megapixels.") from None
    except Exception:  # Pillow raises many types for files it can't read
        raise PhotoError("That file isn't a photo we can use. Choose a JPEG, PNG or WebP.") from None

    image = ImageOps.exif_transpose(image)  # phones store "rotate me" in EXIF; apply it, then drop EXIF
    width, height = image.size
    if min(width, height) < MIN_SIDE:
        raise PhotoError(f"That photo is too small. Choose one at least {MIN_SIDE} × {MIN_SIDE} pixels.")

    crop = crop or centered(width, height)
    side = max(MIN_SIDE, round(min(width, height) * min(max(crop.size, 0.0), 1.0)))
    left = round(min(max(crop.x, 0.0), 1.0) * width)
    top = round(min(max(crop.y, 0.0), 1.0) * height)
    left, top = min(left, width - side), min(top, height - side)  # keep the square inside the photo

    has_alpha = image.mode in ("RGBA", "LA") or (image.mode == "P" and "transparency" in image.info)
    square = image.convert("RGBA" if has_alpha else "RGB").crop((left, top, left + side, top + side))
    square = square.resize((OUTPUT_SIDE, OUTPUT_SIDE), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    square.save(out, format="WEBP", quality=85, method=4)  # no exif=, icc_profile= or xmp=: nothing carried over
    return out.getvalue()


def centered(width: int, height: int) -> Crop:
    shorter = min(width, height)
    return Crop(x=(width - shorter) / 2 / width, y=(height - shorter) / 2 / height, size=1.0)
