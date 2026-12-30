from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models

from accounts.models import User


class Influencer(models.Model):
    """A cast or talent member on the project (the Cast/Talent roster): an
    influencer, actor, singer, host and so on. The model keeps its original
    name, Influencer, so existing data, links and imports keep working."""

    class TalentType(models.TextChoices):
        INFLUENCER = "influencer", "Influencer"
        ACTOR = "actor", "Actor"
        SINGER = "singer", "Singer"
        MUSICIAN = "musician", "Musician"
        DANCER = "dancer", "Dancer"
        COMEDIAN = "comedian", "Comedian"
        HOST = "host", "Host / Presenter"
        CONTESTANT = "contestant", "Contestant"
        ATHLETE = "athlete", "Athlete"
        MODEL = "model", "Model"
        CHEF = "chef", "Chef"
        VOICE = "voice", "Voice artist"
        MAGICIAN = "magician", "Magician"
        OTHER = "other", "Other"

    class Platform(models.TextChoices):
        INSTAGRAM = "instagram", "Instagram"
        TIKTOK = "tiktok", "TikTok"
        YOUTUBE = "youtube", "YouTube"
        KICK = "kick", "Kick"
        TWITCH = "twitch", "Twitch"
        OTHER = "other", "Other"

    name = models.CharField(max_length=150, unique=True)
    # Their Talent Portal login, if they have one.
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="influencer"
    )
    talent_type = models.CharField(
        "type of talent", max_length=12, choices=TalentType.choices, default=TalentType.INFLUENCER
    )
    # What "Other" means for this person, e.g. "Stunt performer".
    talent_type_other = models.CharField("other type of talent", max_length=60, blank=True)
    handle = models.CharField(max_length=100, blank=True, help_text="Social handle, without the @.")
    platform = models.CharField(max_length=15, choices=Platform.choices, blank=True)
    photo = models.ImageField(upload_to="influencers/", blank=True)

    phone = models.CharField(max_length=30, blank=True)
    email = models.EmailField(blank=True)
    address = models.CharField(max_length=255, blank=True)

    agent_name = models.CharField("agent or contact name", max_length=150, blank=True)
    agent_phone = models.CharField("agent or contact phone", max_length=30, blank=True)
    agent_email = models.EmailField("agent or contact email", blank=True)

    travel_needs = models.TextField(blank=True, help_text="Home airport, seating, ground transport, companions, etc.")
    lodging_needs = models.TextField(blank=True, help_text="Room type, nights, accessibility, roommates, etc.")
    needs = models.TextField("other needs", blank=True, help_text="Dietary, equipment, wardrobe, etc.")
    allergies = models.TextField("general allergies", blank=True, help_text="Medications, insects, latex, pollen, etc.")
    # Also listed on the Culinary team's Food allergies page.
    food_allergies = models.TextField(blank=True, help_text="Every food allergy or intolerance.")
    dietary_preferences = models.TextField(blank=True, help_text="Vegetarian, halal, no pork, etc.")
    # Only managers and the person themselves see this and their emergency contacts.
    disabilities = models.TextField("disabilities and special needs", blank=True)

    bio = models.TextField(blank=True)
    # Lists edited as a whole; the serializer checks what's in them.
    links = models.JSONField(default=list, blank=True, help_text="[{label, url}]")
    emergency_contacts = models.JSONField(default=list, blank=True, help_text="[{name, relationship, phone, email}]")
    # Besides the agent or contact above.
    representation = models.JSONField(
        "more agents or agencies", default=list, blank=True, help_text="[{name, company, phone, email}]"
    )

    # The show and the week they're currently in (their latest week on the show).
    show = models.ForeignKey(
        "shows.Show", null=True, blank=True, on_delete=models.SET_NULL, related_name="influencers"
    )
    season = models.PositiveSmallIntegerField(null=True, blank=True, validators=[MinValueValidator(1)])
    week = models.PositiveSmallIntegerField(null=True, blank=True, validators=[MinValueValidator(1)])

    is_active = models.BooleanField(default=True, help_text="Currently on the project.")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]
        verbose_name = "cast/talent member"
        verbose_name_plural = "cast/talent"

    def __str__(self):
        return self.name

    @property
    def role_display(self):
        """Everyone on the roster is a Talent user, with or without a login."""
        return User.Role.TALENT.label

    @property
    def talent_label(self):
        """Their type of talent as shown: e.g. "Actor", or what they entered for Other."""
        if self.talent_type == self.TalentType.OTHER and self.talent_type_other.strip():
            return self.talent_type_other.strip()
        return self.get_talent_type_display()


class InfluencerNote(models.Model):
    influencer = models.ForeignKey(Influencer, on_delete=models.CASCADE, related_name="notes")
    body = models.TextField()
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"Note on {self.influencer}"


class TravelArrangement(models.Model):
    class Kind(models.TextChoices):
        FLIGHT = "flight", "Flight"
        GROUND = "ground", "Ground transport"
        HOTEL = "hotel", "Hotel"
        RAIL = "rail", "Train"
        OTHER = "other", "Other"

    influencer = models.ForeignKey(Influencer, on_delete=models.CASCADE, related_name="travel")
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.FLIGHT)
    provider = models.CharField(max_length=150, blank=True, help_text="Airline, car service, hotel…")
    reference = models.CharField(max_length=100, blank=True, help_text="Flight number, room, booking…")
    confirmation = models.CharField(max_length=100, blank=True)
    depart_location = models.CharField("from", max_length=150, blank=True)
    arrive_location = models.CharField("to", max_length=150, blank=True)
    starts_at = models.DateTimeField(null=True, blank=True, help_text="Departure or check-in.")
    ends_at = models.DateTimeField(null=True, blank=True, help_text="Arrival or check-out.")
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = [models.F("starts_at").asc(nulls_last=True), "created_at"]

    def __str__(self):
        return f"{self.get_kind_display()} for {self.influencer}"
