"""What one copy might sell for: Discogs' price suggestion for its pressing in its media condition
(SPEC.md › Collection rule 5; #55).

Price suggestions are restricted data under Discogs' API terms, so the amount is passed straight
to the copy's owner and never saved, logged or cached (docs/decisions/launch.md).
"""

import logging
import math

import httpx
from sqlalchemy.exc import OperationalError

from app.discogs import DiscogsBusy, RequestQueue

log = logging.getLogger(__name__)

# Our grades → Discogs' names for them, the keys of its answer.
CONDITIONS = {"M": "Mint (M)", "NM": "Near Mint (NM or M-)", "VG+": "Very Good Plus (VG+)", "VG": "Very Good (VG)",
              "G+": "Good Plus (G+)", "G": "Good (G)", "P": "Poor (P)"}


class Unavailable(Exception):
    """Discogs couldn't be asked, or didn't answer in a way we can trust."""


def estimate(queue: RequestQueue, release_id: int, grade: str) -> float | None:
    """US dollars, or None when Discogs has no suggestion for this release in this condition."""
    try:
        answer = queue.price_suggestions(release_id)
    except httpx.HTTPStatusError as error:
        # Discogs also answers 404 when the token's account hasn't filled in its seller settings
        # (seen 2026-12-28). That says nothing about this release.
        no_seller_settings = "seller settings" in error.response.text.lower()
        if error.response.status_code == 404 and not no_seller_settings:
            return None
        log.warning("Discogs price suggestion failed: HTTP %s%s", error.response.status_code,
                    " (seller settings not filled in)" if no_seller_settings else "")
        raise Unavailable from error
    except (DiscogsBusy, httpx.HTTPError, OperationalError, ValueError) as error:
        queue.session.rollback()
        log.warning("Discogs price suggestion failed: %s", type(error).__name__)
        raise Unavailable from error
    if answer == {}:
        return None
    if not isinstance(answer, dict) or not answer.keys() & {*CONDITIONS.values(), "Fair (F)"}:
        log.warning("Discogs price suggestion failed: unexpected answer")
        raise Unavailable
    price = answer.get(CONDITIONS[grade])
    if price is None:
        return None
    value = price.get("value") if isinstance(price, dict) else None
    # Prices come in the token account's currency. A wrong currency shown as dollars is worse than none.
    if (not isinstance(value, int | float) or isinstance(value, bool) or not math.isfinite(value) or value <= 0
            or price.get("currency") != "USD"):
        log.warning("Discogs price suggestion failed: not a price in USD")
        raise Unavailable
    return round(float(value), 2)
