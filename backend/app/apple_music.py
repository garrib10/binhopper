"""Finds an album on Apple Music, so the button can open it instead of a search (#351).

Apple's free search needs no key. Only scripts/find_apple_music.py asks it, never a page visit, and only
the link is kept: no covers, previews or other Apple data.
"""
import re
from urllib.parse import urlsplit

from app.search_words import every_word

# "(2011 Remaster)", "[Super Deluxe Edition]" and " - Remastered" are the same album. Only brackets made of nothing
# but these words count: "(Spanish Version)", "(Volume 2 Deluxe Edition)" and "(Blue Album)" may be other albums.
SAME_ALBUM = r"remaster(?:ed)?|deluxe|expanded|anniversary|edition|mono|stereo|bonus|explicit|reissue"
FILLER = r"\d{4}|\d+(?:st|nd|rd|th)|super|the|original|digital(?:ly)?|new|limited|special|legacy|collector['’]?s|rudy|van|gelder|rvg|mix|with|and|tracks?|version"
EDITION = rf"(?=[^()\[\]]*\b(?:{SAME_ALBUM})\b)(?:(?:{SAME_ALBUM}|{FILLER})\b[\s,/&:+-]*)+"
EDITIONS = re.compile(rf"\s*(?:\({EDITION}\)|\[{EDITION}\]|\s-\s{EDITION}$)", re.I)
ALBUM_PAGE = re.compile(r"/[a-z]{2}/album/(?:[^/]+/)?\d+")
LONGEST_LINK = 300


def key(name):
    """The words of a name in order, without small differences like case, accents, "The" and "&"."""
    return [word for word in every_word(name) if word not in {"the", "and"}]


def same(one, other):
    """The same name. "The The" and "†" have no words to go by, so those have to be written alike."""
    if key(one) or key(other):
        return key(one) == key(other)
    return bool(one.strip()) and one.strip().casefold() == other.strip().casefold()


def album_link(url):
    """The link to keep: only a real Apple Music album page, without tracking."""
    try:
        parts = urlsplit(url or "")
    except ValueError:
        return None
    link = f"https://music.apple.com{parts.path}"
    if parts.scheme == "https" and parts.netloc == "music.apple.com" and ALBUM_PAGE.fullmatch(parts.path) and len(link) <= LONGEST_LINK:
        return link
    return None


def best_match(results, artist, title, year, other_names=None):
    """The link of the result that is surely this album, or None.

    The artist and the title both have to match, and the year, because bands reuse titles: there are two albums
    called "Fleetwood Mac". The nearest year wins, then the original over a "clean" one, then the plain edition.
    """
    found = []
    for place, result in enumerate(results):
        if not isinstance(result, dict):
            continue
        fields = [result.get(name) for name in ("artistName", "collectionName", "collectionViewUrl", "releaseDate")]
        if not all(isinstance(value, str) for value in fields):
            continue
        by, name, link, released = fields[0], fields[1], album_link(fields[2]), fields[3][:4]
        if not link or not released.isdecimal() or not year or (years_off := abs(int(released) - year)) > 1:
            continue
        plain = EDITIONS.sub("", name)
        known_as = other_names and key(plain) and key(f"{by} {plain}") == key(other_names)  # "Led Zeppelin Led Zeppelin IV"
        if known_as or (same(by, artist) and (same(plain, title) or same(name, title))):
            special = plain != name and not same(name, title)
            found.append((years_off, result.get("collectionExplicitness") == "cleaned", special, place, link))
    return min(found)[-1] if found else None
