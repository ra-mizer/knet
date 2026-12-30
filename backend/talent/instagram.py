"""The production's latest Instagram posts, from Instagram's own API."""

import json
import logging
from datetime import timedelta
from urllib.parse import urlencode
from urllib.request import urlopen

from django.conf import settings
from django.utils import timezone

from .models import InstagramFeed

logger = logging.getLogger(__name__)

API = "https://graph.instagram.com"
FIELDS = "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp"
POSTS = 3
TIMEOUT_SECONDS = 6
CHECK_EVERY = timedelta(minutes=30)
# Tokens stop working after 60 days unless they're renewed.
RENEW_EVERY = timedelta(days=7)


def _get(path, **params):
    with urlopen(f"{API}/{path}?{urlencode(params)}", timeout=TIMEOUT_SECONDS) as response:
        return json.load(response)


def _failed(what, error):
    # Only the kind of error: the address in the details has the token in it.
    logger.warning("Instagram: couldn't %s (%s %s)", what, type(error).__name__, getattr(error, "code", ""))


def latest_posts():
    """Up to three posts, newest first. The last ones fetched if Instagram can't be
    reached, and None if it isn't set up."""
    if not settings.INSTAGRAM_ACCESS_TOKEN:
        return None
    now = timezone.now()
    feed, _ = InstagramFeed.objects.get_or_create(pk=1)
    if feed.seed_token != settings.INSTAGRAM_ACCESS_TOKEN:
        feed.seed_token = feed.token = settings.INSTAGRAM_ACCESS_TOKEN
        feed.token_renewed_at, feed.checked_at, feed.posts = now, None, []
    if feed.checked_at and now - feed.checked_at < CHECK_EVERY:
        return feed.posts

    # Saved first, so a slow or failing Instagram isn't asked again by every page.
    feed.checked_at = now
    feed.save()
    if now - feed.token_renewed_at > RENEW_EVERY:
        try:
            feed.token = _get("refresh_access_token", grant_type="ig_refresh_token", access_token=feed.token)[
                "access_token"
            ]
            feed.token_renewed_at = now
        except (OSError, ValueError, KeyError, TypeError) as error:
            _failed("renew the token", error)
    try:
        rows = _get("me/media", fields=FIELDS, limit=POSTS, access_token=feed.token)["data"]
        feed.posts = [
            {
                "id": row["id"],
                "caption": row.get("caption", ""),
                # Videos have a still; some have no picture at all.
                "image": row.get("thumbnail_url")
                or (row.get("media_url") if row.get("media_type") != "VIDEO" else None),
                "url": row["permalink"],
                "posted_at": row.get("timestamp"),
            }
            for row in rows[:POSTS]
        ]
    except (OSError, ValueError, KeyError, TypeError) as error:
        _failed("get the latest posts", error)
    feed.save()
    return feed.posts
