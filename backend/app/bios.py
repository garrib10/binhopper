"""Discogs writes links in an artist's bio as codes: [a46481] is John Lennon (#355). This makes them plain text."""
import re

from sqlalchemy import select

from app.models import Album, Artist
from app.search_words import without_number

KINDS = {"a": "artists", "l": "labels", "m": "masters", "r": "releases"}
UNKNOWN = {"artists": "another artist", "labels": "a label", "masters": "an album", "releases": "a record"}
MOST_BYTES = 65000  # MySQL TEXT
LONGEST_ID = 9  # digits; more isn't an id, and a database can't look it up

# [a46481], [m=27457] and [r=1222236] hold an id. An artist or label after "=" is a name: [a=311] is the band. Without
# "=" only small letters count: "[A1]" can be a side.
ID = r"\[(?:[alrm]|[mrMR]=)\d+\]"
INSIDE = r"(?:[^\[\]\n]|\[[^\[\]\n]*\])"  # text that may hold a pair of brackets
STYLE = r"(?:\[/?[biusBIUS]\])*"
# One pass, so a name that's put in isn't read as a code itself. Every part stops at the next bracket: a bio full of
# codes that never close stays fast.
CODE = re.compile("|".join([
    rf"(?<!\w)(?:\"{STYLE}{ID}{STYLE}\"|“{STYLE}{ID}{STYLE}”|'{STYLE}{ID}{STYLE}'|‘{STYLE}{ID}{STYLE}’)(?!\w)",
    ID,
    rf"\[[almruALMRU]=(?P<name>{INSIDE}+)\]",
    rf"(?i:\[/?(?:url|img|quote)(?:={INSIDE}*)?\])", r"\[/?(?P<style>[biusBIUS])\]",
    r"(?i:\[(?:url|img|quote)=[^\[\]\s]*|\[[almru]=\]?)|\[[almr]\d*$",  # cut off, or never closed
]))
ONE_ID = re.compile(ID)


def parts(code):
    """("artists", 46481) for "[a46481]"; the id is None when it's too long to be one."""
    digits = re.sub(r"\D", "", code)
    return KINDS[code[1].lower()], int(digits) if len(digits) <= LONGEST_ID else None


def ids_in(bio):
    """The Discogs ids a bio mentions: {"artists": {46481}, ...}."""
    found = {kind: set() for kind in KINDS.values()}
    for code in ONE_ID.findall(bio or ""):
        kind, identifier = parts(code)
        if identifier is not None:
            found[kind].add(identifier)
    return found


def plain_bio(bio, names):
    """The bio without codes. `names`: {"artists": {46481: "John Lennon"}, ...}; an id that isn't there gets a
    general word, so the sentence still reads. Ordinary brackets stay."""
    if not bio:
        return bio
    folded = bio.lower()
    # Where each style last ends. "[b]" is only bold if a "[/b]" follows: "pEneLOpe[s]" isn't a code.
    ends = {letter: folded.rfind(f"[/{letter}]") for letter in "bius"}

    def plain(match):
        if match["style"]:
            closes = match[0][1] == "/"
            return "" if closes or match.start() < ends[match["style"].lower()] else match[0]
        if match["name"]:
            return without_number(match["name"])
        code = ONE_ID.search(match[0])
        if not code:
            return ""
        kind, identifier = parts(code[0])
        name = names.get(kind, {}).get(identifier)
        if not name:
            return UNKNOWN[kind]  # without quotes: the song "a record" would read oddly
        return name if match[0] == code[0] else f"{match[0][0]}{name}{match[0][-1]}"

    return CODE.sub(plain, bio).strip().encode()[:MOST_BYTES].decode(errors="ignore")


def stored_bio(session, bio):
    """A bio from the Discogs API as it should be stored, with the names the database has."""
    ids, names = ids_in(bio), {}
    for kind, model, key, name in (("artists", Artist, Artist.discogs_artist_id, Artist.name),
                                   ("masters", Album, Album.discogs_master_id, Album.title)):
        if ids[kind]:  # names from the API are temporary, so they can't go into a bio
            names[kind] = dict(session.execute(select(key, name).where(key.in_(ids[kind]), model.api_fetched_at.is_(None))).all())
    return plain_bio(bio, names)
