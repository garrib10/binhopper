"""Finds an album on Apple Music, so the button can open it instead of a search (#351).

Apple's free search needs no key. Only scripts/find_apple_music.py asks it, never a page visit, and only
the link is kept: no covers, previews or other Apple data.
"""
import re
from urllib.parse import urlsplit

from app.search_words import words

# "(2011 Remaster)", "[Deluxe Edition]" and " - Remastered" are the same album. "(Blue Album)" may not be.
EDITION = r"[^()\[\]]*\b(?:remaster(?:ed)?|deluxe|edition|expanded|anniversary|version|mono|stereo|bonus|explicit|reissue)\b[^()\[\]]*"
EDITIONS = re.compile(rf"\s*(?:\({EDITION}\)|\[{EDITION}\]|\s-\s{EDITION}$)", re.I)


def key(name):
    """The words of a name in order, without small differences like case, accents, "The" and "&"."""
    return [word for word in words(name) if word not in {"the", "and"}]


def album_link(url):
    """The link to keep: only a real Apple Music album page, without tracking."""
    parts = urlsplit(url or "")
    if parts.scheme == "https" and parts.netloc == "music.apple.com" and re.match(r"/[a-z]{2}/album/", parts.path):
        return f"https://music.apple.com{parts.path}"[:300]
    return None


def best_match(results, artist, title, year, other_names=None):
    """The link of the result that is surely this album, or None.

    The artist and the title both have to match, and the year, because bands reuse titles: there are two albums
    called "Fleetwood Mac". The plainest edition wins.
    """
    found = []
    for result in results:
        if not isinstance(result, dict):
            continue
        by, name, link = result.get("artistName") or "", result.get("collectionName") or "", album_link(result.get("collectionViewUrl"))
        released = str(result.get("releaseDate") or "")[:4]
        if not link or not released.isdecimal() or not year or abs(int(released) - year) > 1:
            continue
        plain = EDITIONS.sub("", name)
        same = key(by) == key(artist) and key(plain) == key(title)
        known_as = other_names and key(f"{by} {plain}") == key(other_names)  # "Led Zeppelin Led Zeppelin IV"
        if key(plain) and (same or known_as):
            found.append((len(name), link))
    return min(found)[1] if found else None
