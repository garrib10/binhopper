"""Profile photo: upload, see and remove your own (Account settings rule 3; AC-35 to AC-38; #145).

Photos are private: only the signed-in owner can load theirs (shareable profiles are Later).
"""

from datetime import UTC, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db import get_session
from app.models import ProfilePhoto, User
from app.photos import MAX_UPLOAD_BYTES, Crop, PhotoError, process
from app.rate_limit import Limit
from app.routers.me import Now
from app.sessions import current_user

router = APIRouter(prefix="/api/me/photo", tags=["account"])

DB = Annotated[Session, Depends(get_session)]
Me = Annotated[User, Depends(current_user)]

# Enough to try a few crops; stops a script from filling the database.
UPLOADS = Limit("photo-upload", 20, timedelta(hours=1))
ACCEPTED = {"image/jpeg", "image/png", "image/webp"}


@router.put("")
async def upload_photo(request: Request, user: Me, db: DB, now: Now,
                       x: Annotated[float | None, Query(ge=0, le=1)] = None,
                       y: Annotated[float | None, Query(ge=0, le=1)] = None,
                       size: Annotated[float | None, Query(gt=0, le=1)] = None):
    """The photo is the request body (Content-Type image/jpeg, image/png or image/webp);
    x, y and size choose the square to keep (see app.photos.Crop); without them, the middle square."""
    content_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if content_type not in ACCEPTED:
        raise HTTPException(415, "Choose a JPEG, PNG or WebP photo.")
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "That photo is over 10 MB. Choose a smaller one.")
    if UPLOADS.hit(db, str(user.id), now):
        raise UPLOADS.too_many(now)
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_UPLOAD_BYTES:  # a missing or wrong Content-Length can't get past this
            raise HTTPException(413, "That photo is over 10 MB. Choose a smaller one.")
    try:
        crop = None if x is None and y is None and size is None else Crop(x=x or 0.0, y=y or 0.0, size=size or 1.0)
        image = await run_in_threadpool(process, bytes(data), crop)  # CPU work: keep the server responsive
    except PhotoError as err:
        raise HTTPException(422, str(err)) from None
    # Milliseconds, and always above the last one, so a new photo always gets a new URL.
    version = int(now.replace(tzinfo=UTC).timestamp() * 1000)
    for attempt in range(2):
        photo = db.get(ProfilePhoto, user.id)
        if photo is None:
            db.add(ProfilePhoto(user_id=user.id, image=image, content_type="image/webp", updated_at=now, version=version))
        else:
            photo.image, photo.content_type, photo.updated_at = image, "image/webp", now
            photo.version = max(version, photo.version + 1)
        try:
            db.commit()
            break
        except IntegrityError:  # two first uploads at once: the other one made the row, so update it
            db.rollback()
            if attempt:
                raise
    db.refresh(user)
    return {"photo": user.photo_version}


@router.get("")
def get_photo(user: Me, db: DB):
    photo = db.get(ProfilePhoto, user.id)
    if photo is None:
        raise HTTPException(404, "No photo")
    # The URL carries ?v=<version>, so the browser may keep it; "private" keeps it out of shared caches.
    return Response(photo.image, media_type=photo.content_type,
                    headers={"Cache-Control": "private, max-age=31536000, immutable",
                             "X-Content-Type-Options": "nosniff"})


@router.delete("", status_code=204)
def remove_photo(user: Me, db: DB):
    photo = db.get(ProfilePhoto, user.id)
    if photo is not None:
        db.delete(photo)
        db.commit()
        db.expire(user, ["photo"])
    return Response(status_code=204)
