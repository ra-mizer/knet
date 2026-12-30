"""The Talent Portal: the calendar and texts that are only for cast/talent."""

import logging
from pathlib import Path

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import Q
from django.db.models.signals import post_delete
from django.dispatch import receiver

from documents.models import ALLOWED_EXTENSIONS, private_storage

logger = logging.getLogger(__name__)


class TalentEventQuerySet(models.QuerySet):
    def for_influencer(self, influencer):
        """Items for this person: the ones they're picked for, and those for all talent."""
        return self.filter(Q(influencers=influencer) | Q(influencers__isnull=True)).distinct()


class TalentEvent(models.Model):
    """An item on the talent calendar. It's kept apart from the crew's Event so
    it never shows on the Master Schedule, call sheets or anyone's crew week."""

    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    start = models.DateTimeField()
    end = models.DateTimeField()
    all_day = models.BooleanField(default=False)
    location = models.CharField(max_length=255, blank=True)
    # Nobody picked means it's for all talent.
    influencers = models.ManyToManyField("influencers.Influencer", blank=True, related_name="talent_events")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = TalentEventQuerySet.as_manager()

    class Meta:
        ordering = ["start", "title"]

    def __str__(self):
        return self.title


class TalentMessage(models.Model):
    """A text from a Director to cast/talent. It goes to each person as a Slack
    direct message and stays in their portal under Messages."""

    body = models.TextField()
    # Sent to everyone active at the time, rather than to people picked by name.
    to_everyone = models.BooleanField(default=False)
    sent_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.body[:60]


class TalentMessageRecipient(models.Model):
    class SlackStatus(models.TextChoices):
        PENDING = "pending", "Sending"
        SENT = "sent", "Sent on Slack"
        NOT_FOUND = "not_found", "Not on Slack"
        MUTED = "muted", "Turned Slack messages off"
        FAILED = "failed", "Slack couldn't deliver it"
        UNAVAILABLE = "unavailable", "Slack isn't set up"

    message = models.ForeignKey(TalentMessage, on_delete=models.CASCADE, related_name="recipients")
    influencer = models.ForeignKey(
        "influencers.Influencer", on_delete=models.CASCADE, related_name="talent_messages"
    )
    slack_status = models.CharField(max_length=12, choices=SlackStatus.choices, default=SlackStatus.PENDING)

    class Meta:
        ordering = ["influencer__name"]
        constraints = [
            models.UniqueConstraint(fields=["message", "influencer"], name="one_copy_per_recipient"),
        ]

    def __str__(self):
        return f"{self.influencer}: {self.get_slack_status_display()}"


class TalentStats(models.Model):
    """How someone is doing on a show, for one season. Entered by Directors; blank
    means it hasn't been posted yet."""

    influencer = models.ForeignKey("influencers.Influencer", on_delete=models.CASCADE, related_name="show_stats")
    show = models.ForeignKey("shows.Show", on_delete=models.CASCADE, related_name="talent_stats")
    season = models.PositiveSmallIntegerField(null=True, blank=True)
    rank = models.PositiveSmallIntegerField(null=True, blank=True, validators=[MinValueValidator(1)])
    votes = models.PositiveIntegerField(null=True, blank=True)
    challenge_wins = models.PositiveSmallIntegerField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = "talent stats"
        constraints = [
            models.UniqueConstraint(fields=["influencer", "show", "season"], name="one_talent_stats_per_season"),
            models.UniqueConstraint(
                fields=["influencer", "show"], condition=Q(season=None), name="one_talent_stats_without_season"
            ),
        ]

    def __str__(self):
        return f"{self.influencer} on {self.show}"


class TalentMedia(models.Model):
    """A photo, video or sound file from talent for the media team. It arrives in
    pieces (see views.PortalMediaViewSet) and is stored privately, like documents."""

    KINDS = {
        "photo": ["jpg", "jpeg", "png", "gif", "webp", "heic"],
        "video": ["mp4", "mov", "m4v", "webm"],
        "audio": ["mp3", "m4a", "wav"],
    }
    MAX_MB = 500

    # Kept if they leave the roster.
    influencer = models.ForeignKey(
        "influencers.Influencer", null=True, blank=True, on_delete=models.SET_NULL, related_name="media"
    )
    title = models.CharField(max_length=200)
    notes = models.TextField(blank=True)
    file = models.FileField(upload_to="talent-media/%Y/%m/", storage=private_storage)
    size = models.PositiveBigIntegerField()
    # How much has arrived so far. Only finished uploads are listed.
    received = models.PositiveBigIntegerField(default=0)
    is_complete = models.BooleanField(default=False)
    downloaded_at = models.DateTimeField(null=True, blank=True)
    downloaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-pk"]
        verbose_name_plural = "talent media"

    def __str__(self):
        return self.title

    @staticmethod
    def kind_of(name):
        """"photo", "video" or "audio", or None for a type that isn't accepted."""
        extension = Path(name).suffix.lower().lstrip(".")
        return next((kind for kind, extensions in TalentMedia.KINDS.items() if extension in extensions), None)

    @property
    def kind(self):
        return self.kind_of(self.file.name)

    @property
    def file_name(self):
        return Path(self.file.name).name

    def delete(self, *args, **kwargs):
        name = self.file.name
        result = super().delete(*args, **kwargs)
        try:
            self.file.storage.delete(name)
        except OSError as error:  # Windows won't delete a file someone has open.
            logger.warning("Talent media: couldn't delete %s: %s", name, error)
        return result


class TalentFile(models.Model):
    """A document or picture on someone's profile, added by them for production.
    Stored privately, like documents."""

    class Kind(models.TextChoices):
        DOCUMENT = "document", "Document"
        PICTURE = "picture", "Picture"

    EXTENSIONS = {"document": ALLOWED_EXTENSIONS, "picture": ["jpg", "jpeg", "png", "gif", "webp"]}
    MAX_PICTURES = 3
    MAX_MB = 20

    influencer = models.ForeignKey("influencers.Influencer", on_delete=models.CASCADE, related_name="files")
    kind = models.CharField(max_length=10, choices=Kind.choices)
    title = models.CharField(max_length=200, blank=True)
    file = models.FileField(upload_to="talent-files/%Y/%m/", storage=private_storage)
    # For things like IDs and tax forms: hidden from the rest of the crew.
    managers_only = models.BooleanField(default=False)
    # Pictures: K-Net shows a copy of this one wherever they appear (talent.pictures).
    is_profile_picture = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-pk"]

    def __str__(self):
        return self.title or self.file_name

    @property
    def file_name(self):
        return Path(self.file.name).name


@receiver(post_delete, sender=TalentFile)
def remove_file(sender, instance, **kwargs):
    # A signal, so files also go when their person is taken off the roster.
    try:
        instance.file.storage.delete(instance.file.name)
    except OSError as error:  # Windows won't delete a file someone has open.
        logger.warning("Talent files: couldn't delete %s: %s", instance.file.name, error)


class InstagramFeed(models.Model):
    """The latest Instagram posts, kept so the portal doesn't ask Instagram every
    time. One row. The token isn't in the admin or the API."""

    # The token from the settings, and the newer one it has been swapped for.
    seed_token = models.TextField(blank=True)
    token = models.TextField(blank=True)
    token_renewed_at = models.DateTimeField(null=True, blank=True)
    posts = models.JSONField(default=list, blank=True)
    checked_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return "Instagram feed"
