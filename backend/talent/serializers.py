from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import FileExtensionValidator
from rest_framework import serializers

from announcements.models import Announcement
from culinary.models import MenuItem
from influencers.models import Influencer, TravelArrangement
from influencers.serializers import InfluencerSerializer, ProfileListsMixin, TravelArrangementSerializer
from tasks.models import Task

from .models import TalentEvent, TalentFile, TalentMedia, TalentMessage, TalentMessageRecipient, TalentStats

# For Directors, Assistants and Site Managers


class TalentEventSerializer(serializers.ModelSerializer):
    influencer_names = serializers.SerializerMethodField()

    class Meta:
        model = TalentEvent
        fields = [
            "id",
            "title",
            "description",
            "start",
            "end",
            "all_day",
            "location",
            "influencers",
            "influencer_names",
        ]
        extra_kwargs = {"title": {"error_messages": {"blank": "Give this a name."}}}

    def get_influencer_names(self, event):
        return [influencer.name for influencer in event.influencers.all()]

    def validate(self, attrs):
        start = attrs.get("start", getattr(self.instance, "start", None))
        end = attrs.get("end", getattr(self.instance, "end", None))
        if start and end and end < start:
            raise serializers.ValidationError({"end": "The end time can't be before the start time."})
        return attrs


class TalentMessageRecipientSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source="influencer.name", read_only=True)
    photo = serializers.ImageField(source="influencer.photo", read_only=True)
    slack_status_display = serializers.CharField(source="get_slack_status_display", read_only=True)

    class Meta:
        model = TalentMessageRecipient
        fields = ["influencer", "name", "photo", "slack_status", "slack_status_display"]


class TalentMessageSerializer(serializers.ModelSerializer):
    """Sending: {"body", "to_everyone": true} or {"body", "influencers": [ids]}."""

    MAX_LENGTH = 1000

    body = serializers.CharField(max_length=MAX_LENGTH, error_messages={"blank": "Write a message first."})
    influencers = serializers.PrimaryKeyRelatedField(
        queryset=Influencer.objects.filter(is_active=True), many=True, write_only=True, required=False
    )
    recipients = TalentMessageRecipientSerializer(many=True, read_only=True)
    sent_by_name = serializers.CharField(source="sent_by.get_full_name", read_only=True, default=None)

    class Meta:
        model = TalentMessage
        fields = ["id", "body", "to_everyone", "influencers", "recipients", "sent_by_name", "created_at"]

    def validate(self, attrs):
        picked = attrs.pop("influencers", [])
        if attrs.get("to_everyone"):
            picked = list(Influencer.objects.filter(is_active=True))
            if not picked:
                raise serializers.ValidationError({"influencers": "There's no active talent on the roster."})
        if not picked:
            raise serializers.ValidationError({"influencers": "Pick at least one person."})
        attrs["people"] = {person.pk: person for person in picked}.values()
        return attrs

    def create(self, validated_data):
        people = validated_data.pop("people")
        message = TalentMessage.objects.create(**validated_data)
        TalentMessageRecipient.objects.bulk_create(
            [TalentMessageRecipient(message=message, influencer=person) for person in people]
        )
        return message


class TalentRosterSerializer(serializers.ModelSerializer):
    """Everyone on the roster is a Talent user; this says whether each has a login."""

    talent_label = serializers.CharField(read_only=True)
    role_display = serializers.CharField(read_only=True)
    show_name = serializers.CharField(source="show.name", read_only=True, default=None)
    has_login = serializers.SerializerMethodField()
    user = serializers.SerializerMethodField()
    login_email = serializers.SerializerMethodField()
    last_login = serializers.SerializerMethodField()

    class Meta:
        model = Influencer
        fields = [
            "id",
            "name",
            "photo",
            "talent_label",
            "role_display",
            "phone",
            "email",
            "is_active",
            "show",
            "show_name",
            "season",
            "week",
            "has_login",
            "user",
            "login_email",
            "last_login",
        ]

    def _login(self, influencer):
        user = influencer.user
        return user if user and user.is_active else None

    def get_has_login(self, influencer):
        return self._login(influencer) is not None

    def get_user(self, influencer):
        """Their account's ID, for giving them tasks."""
        login = self._login(influencer)
        return login.pk if login else None

    def get_login_email(self, influencer):
        # Kept when the login is off, so turning it back on starts from the same email.
        return influencer.user.email if influencer.user else None

    def get_last_login(self, influencer):
        login = self._login(influencer)
        return login.last_login if login else None


class TalentLoginSerializer(serializers.Serializer):
    """A login for someone on the roster. Without a password, one is made up."""

    email = serializers.EmailField()
    password = serializers.CharField(
        required=False, allow_blank=True, trim_whitespace=False, validators=[validate_password]
    )

    def validate_email(self, email):
        return email.lower()


class NewTalentSerializer(InfluencerSerializer):
    """The roster details for a new Talent user."""

    class Meta(InfluencerSerializer.Meta):
        fields = ["name", "talent_type", "talent_type_other", "phone", "email", "show", "season"]
        extra_kwargs = {
            "email": {"required": True, "allow_blank": False},
            "show": {
                "required": True,
                "allow_null": False,
                "error_messages": {"required": "Pick their show.", "null": "Pick their show."},
            },
            "season": InfluencerSerializer.Meta.extra_kwargs["season"],
        }

    # Only the fields above; the profile's lists are filled in later.
    links = emergency_contacts = representation = None
    notes = travel = upcoming_events = None


class TalentShowSerializer(InfluencerSerializer):
    """The show and season for someone already on the roster."""

    class Meta(InfluencerSerializer.Meta):
        fields = ["show", "season"]

    links = emergency_contacts = representation = None
    notes = travel = upcoming_events = None


class TalentStatsSerializer(serializers.ModelSerializer):
    """One person's numbers. Their show and season come from the roster."""

    influencer = serializers.PrimaryKeyRelatedField(
        queryset=Influencer.objects.filter(is_active=True, show__isnull=False)
    )

    class Meta:
        model = TalentStats
        fields = ["influencer", "rank", "votes", "challenge_wins"]
        extra_kwargs = {field: {"required": True} for field in ("rank", "votes", "challenge_wins")}


class TalentMediaSerializer(serializers.ModelSerializer):
    """A finished upload, for the person who sent it and the media team."""

    influencer_name = serializers.CharField(source="influencer.name", read_only=True, default=None)
    influencer_photo = serializers.ImageField(source="influencer.photo", read_only=True, default=None)
    downloaded_by_name = serializers.CharField(source="downloaded_by.get_full_name", read_only=True, default=None)
    kind = serializers.CharField(read_only=True)
    file_name = serializers.CharField(read_only=True)

    class Meta:
        model = TalentMedia
        fields = [
            "id",
            "influencer",
            "influencer_name",
            "influencer_photo",
            "title",
            "notes",
            "kind",
            "file_name",
            "size",
            "downloaded_at",
            "downloaded_by_name",
            "created_at",
        ]
        read_only_fields = fields


class NewMediaSerializer(serializers.Serializer):
    """What's about to be uploaded. Without a title, the file's name is used."""

    file_name = serializers.CharField(max_length=200)
    size = serializers.IntegerField(min_value=1, error_messages={"min_value": "This file is empty."})
    title = serializers.CharField(max_length=200, required=False, allow_blank=True)
    notes = serializers.CharField(max_length=2000, required=False, allow_blank=True)

    def validate_file_name(self, name):
        if TalentMedia.kind_of(name) is None:
            raise serializers.ValidationError("Photos, videos (MP4, MOV, WebM) and audio (MP3, M4A, WAV) only.")
        return name

    def validate_size(self, size):
        if size > TalentMedia.MAX_MB * 1024 * 1024:
            raise serializers.ValidationError(f"Files can be up to {TalentMedia.MAX_MB} MB.")
        return size


# For the portal itself. These list exactly what talent can see.


class PortalProfileSerializer(ProfileListsMixin, serializers.ModelSerializer):
    """Someone's own profile. It's the roster entry the crew sees, less the crew's
    notes. Their name and show are changed by production."""

    talent_label = serializers.CharField(read_only=True)
    show_name = serializers.CharField(source="show.name", read_only=True, default=None)

    class Meta:
        model = Influencer
        fields = [
            "name",
            "talent_label",
            "photo",
            "show_name",
            "season",
            "week",
            "bio",
            "platform",
            "handle",
            "links",
            "phone",
            "email",
            "address",
            "emergency_contacts",
            "allergies",
            "food_allergies",
            "dietary_preferences",
            "disabilities",
            "needs",
            "agent_name",
            "agent_phone",
            "agent_email",
            "representation",
            "travel_needs",
            "lodging_needs",
        ]
        read_only_fields = ["name", "photo", "season", "week"]
        extra_kwargs = {"bio": {"max_length": 3000}}

    def validate_handle(self, handle):
        return handle.strip().lstrip("@")


class PortalTravelSerializer(TravelArrangementSerializer):
    """Their flights and other travel. Lodging is booked by production."""

    class Meta(TravelArrangementSerializer.Meta):
        fields = [field for field in TravelArrangementSerializer.Meta.fields if field != "influencer"]

    def validate_kind(self, kind):
        if kind == TravelArrangement.Kind.HOTEL:
            raise serializers.ValidationError("Production adds lodging.")
        return kind


class TalentFileSerializer(serializers.ModelSerializer):
    file = serializers.FileField(write_only=True)
    file_name = serializers.CharField(read_only=True)
    size = serializers.SerializerMethodField()

    class Meta:
        model = TalentFile
        fields = ["id", "influencer", "kind", "title", "file", "file_name", "size", "managers_only", "is_profile_picture", "created_at"]
        read_only_fields = ["influencer", "is_profile_picture"]

    def get_size(self, item):
        try:
            return item.file.size
        except OSError:
            return None

    def validate(self, attrs):
        file, kind = attrs["file"], attrs["kind"]
        try:
            FileExtensionValidator(TalentFile.EXTENSIONS[kind])(file)
            if kind == TalentFile.Kind.PICTURE:
                serializers.ImageField().run_validation(file)
        except (DjangoValidationError, serializers.ValidationError):
            raise serializers.ValidationError(
                {
                    "file": "Pictures can be JPG, PNG, GIF or WebP."
                    if kind == TalentFile.Kind.PICTURE
                    else "Documents can be PDF, Word, Excel, CSV, text or a photo."
                }
            )
        if file.size > TalentFile.MAX_MB * 1024 * 1024:
            raise serializers.ValidationError({"file": f"Files can be up to {TalentFile.MAX_MB} MB."})
        return attrs


class PortalAnnouncementSerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(source="created_by.get_full_name", read_only=True, default=None)

    class Meta:
        model = Announcement
        fields = ["id", "title", "body", "pinned", "created_by_name", "created_at"]


class PortalMessageSerializer(serializers.ModelSerializer):
    """No recipient list: who else got a text isn't theirs to see."""

    sent_by_name = serializers.CharField(source="sent_by.get_full_name", read_only=True, default=None)

    class Meta:
        model = TalentMessage
        fields = ["id", "body", "sent_by_name", "created_at"]


class PortalMenuItemSerializer(serializers.ModelSerializer):
    """What's being served and what's in it. The kitchen's notes stay with Culinary."""

    meal_display = serializers.CharField(source="get_meal_display", read_only=True)
    ingredients = serializers.SerializerMethodField()

    class Meta:
        model = MenuItem
        fields = ["id", "name", "date", "meal", "meal_display", "ingredients"]

    def get_ingredients(self, item):
        return [ingredient.name for ingredient in item.ingredients.all()]


class PortalTaskSerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(source="created_by.get_full_name", read_only=True, default=None)
    is_overdue = serializers.BooleanField(read_only=True)

    class Meta:
        model = Task
        fields = [
            "id",
            "title",
            "description",
            "due_date",
            "priority",
            "status",
            "is_overdue",
            "created_by_name",
            "completed_at",
        ]
        # They tick tasks off; everything else is the Director's.
        read_only_fields = [field for field in fields if field != "status"]
