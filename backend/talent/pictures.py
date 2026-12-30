"""The one picture of someone that K-Net shows: Influencer.photo. Talent set it from
their profile or Account page, and Directors and Assistants from Cast/Talent."""

import logging
from io import BytesIO
from uuid import uuid4

from django.core.files.base import ContentFile
from django.db import transaction
from PIL import Image, ImageOps
from rest_framework.exceptions import ValidationError

from influencers.models import Influencer

from .models import TalentFile

logger = logging.getLogger(__name__)

MAX_SIDE = 800


def _small_copy(file):
    """A web-sized JPEG. Phones' photos also carry where they were taken, which this leaves out."""
    with Image.open(file) as original:
        image = ImageOps.exif_transpose(original).convert("RGBA")
    image.thumbnail((MAX_SIDE, MAX_SIDE))
    flat = Image.new("RGB", image.size, "white")
    flat.paste(image, mask=image.getchannel("A"))
    out = BytesIO()
    flat.save(out, "JPEG", quality=88)
    return ContentFile(out.getvalue())


def set_profile_picture(influencer, file, picture=None):
    """Shows a copy of this file for them everywhere. `picture` is the one of
    their own pictures it came from, if any."""
    try:
        copy = _small_copy(file)
    except (OSError, Image.DecompressionBombError):  # Damaged, or absurdly large.
        raise ValidationError({"photo": ["This picture couldn't be used. Try another one."]})
    old = influencer.photo.name
    with transaction.atomic():
        influencer.photo.save(f"{uuid4().hex}.jpg", copy, save=False)
        influencer.save(update_fields=["photo"])
        influencer.files.filter(is_profile_picture=True).update(is_profile_picture=False)
        if picture:
            TalentFile.objects.filter(pk=picture.pk).update(is_profile_picture=True)
    _remove(influencer, old)


def clear_profile_picture(influencer):
    old = influencer.photo.name
    with transaction.atomic():
        Influencer.objects.filter(pk=influencer.pk).update(photo="")
        influencer.files.update(is_profile_picture=False)
    influencer.photo = ""
    _remove(influencer, old)


def _remove(influencer, name):
    if not name:
        return
    try:
        Influencer._meta.get_field("photo").storage.delete(name)
    except OSError as error:  # Windows won't delete a file someone has open.
        logger.warning("Couldn't delete %s's old picture %s: %s", influencer, name, error)
