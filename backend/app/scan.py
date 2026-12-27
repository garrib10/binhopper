"""Barcode lookup (SPEC.md › Barcode scan; #50). Discogs stores barcodes as printed
("0 7599-27313-2 9"); a scan gives digits. Both are compared as digits only."""

import re


def barcode_digits(value: str | None) -> str | None:
    digits = re.sub(r"\D", "", value or "")[:20]
    return digits or None


def candidates(digits: str) -> list[str]:
    """A 12-digit UPC-A and its 13-digit EAN form ("0" + UPC) are the same code."""
    found = [digits]
    if len(digits) == 12:
        found.append("0" + digits)
    if len(digits) == 13 and digits.startswith("0"):
        found.append(digits[1:])
    return found
