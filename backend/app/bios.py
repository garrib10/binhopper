"""Discogs writes links in an artist's bio as codes: [a46481] is John Lennon (#355). This makes them plain text."""
import re

from app.search_words import without_number

KINDS = {"a": "artists", "l": "labels", "m": "masters", "r": "releases"}
UNKNOWN = {"artists": "another artist", "labels": "a label", "masters": "an album", "releases": "a record"}
# [a46481], [m=27457] and [r=1222236] hold an id. An artist or label after "=" is a name: [a=311] is the band.
BY_ID = re.compile(r"\[(?:([alrm])|([mr])=)(\d+)\]")  # small letters only: "[A1]" can be a side
QUOTED = re.compile(r"([\"“”'‘’])((?:\[[biusBIUS]\])*)" + BY_ID.pattern + r"((?:\[/[biusBIUS]\])*)([\"“”'‘’])")
BY_NAME = re.compile(r"\[[almru]=((?:[^\[\]\n]|\[[^\[\]\n]*\])+)\]", re.I)
LINK = re.compile(r"\[url(?:=[^\]\n]*)?\](.*?)\[/url\]", re.I | re.S)
# What's left over: bold and italic, and codes that were never closed.
LEFTOVER = re.compile(r"\[/?(?:[bius]|url|img|quote)\]|\[(?:url|img)=[^\]\s]*\]?|\[[almru]=|\[[almr]\d*$", re.I)


def ids_in(bio):
    """The Discogs ids a bio mentions: {"artists": {46481}, ...}."""
    found = {kind: set() for kind in KINDS.values()}
    for match in BY_ID.finditer(bio or ""):
        found[KINDS[match[1] or match[2]]].add(int(match[3]))
    return found


def plain_bio(bio, names):
    """The bio without codes. `names`: {"artists": {46481: "John Lennon"}, ...}; an id that isn't there gets a
    general word, so the sentence still reads. Ordinary brackets stay."""
    if not bio:
        return bio

    def known(kind, identifier):
        return names.get(KINDS[kind], {}).get(int(identifier))

    def unquoted(match):  # his song "a record" would read oddly in quotes
        kind = match[3] or match[4]
        return match[0] if known(kind, match[5]) else UNKNOWN[KINDS[kind]]

    text = LINK.sub(lambda match: match[1], bio)
    text = QUOTED.sub(unquoted, text)
    text = BY_ID.sub(lambda match: known(match[1] or match[2], match[3]) or UNKNOWN[KINDS[match[1] or match[2]]], text)
    text = BY_NAME.sub(lambda match: without_number(match[1]), text)
    return LEFTOVER.sub("", text).strip()
