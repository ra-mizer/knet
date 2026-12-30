from django.core.validators import URLValidator
from django.utils import timezone
from rest_framework import serializers

from schedule.models import Event

from .models import Influencer, InfluencerNote, TravelArrangement


class RowsField(serializers.ListField):
    """A short list kept on the profile, such as links. Problems come back as one
    message that says which row it is."""

    def __init__(self, **kwargs):
        super().__init__(required=False, max_length=10, **kwargs)

    def run_child_validation(self, data):
        rows = []
        for number, row in enumerate(data, 1):
            try:
                # On its own, so a partial save of the profile still needs whole rows.
                serializer = type(self.child)(data=row)
                serializer.is_valid(raise_exception=True)
                rows.append(dict(serializer.validated_data))
            except serializers.ValidationError as error:
                message = error.detail
                while isinstance(message, (dict, list)):
                    message = next(iter(message.values() if isinstance(message, dict) else message))
                raise serializers.ValidationError([f"Number {number}: {message}"])
        return rows


class LinkSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=60, allow_blank=True, default="")
    url = serializers.CharField(
        max_length=300,
        error_messages={"blank": "Enter the link.", "required": "Enter the link."},
    )

    def validate_url(self, url):
        if "://" not in url:
            url = f"https://{url}"
        # Web links only: these are shown to the crew to click.
        URLValidator(schemes=["http", "https"], message="Enter a web address, like instagram.com/name.")(url)
        return url


class ContactRowSerializer(serializers.Serializer):
    phone = serializers.CharField(max_length=30, allow_blank=True, default="")
    email = serializers.EmailField(allow_blank=True, default="")


class EmergencyContactSerializer(ContactRowSerializer):
    name = serializers.CharField(max_length=150, error_messages={"blank": "Enter their name."})
    relationship = serializers.CharField(max_length=60, allow_blank=True, default="")
    phone = serializers.CharField(
        max_length=30, error_messages={"blank": "Enter their phone number.", "required": "Enter their phone number."}
    )


class RepresentativeSerializer(ContactRowSerializer):
    name = serializers.CharField(max_length=150, allow_blank=True, default="")
    company = serializers.CharField(max_length=150, allow_blank=True, default="")

    def validate(self, attrs):
        if not (attrs["name"] or attrs["company"]):
            raise serializers.ValidationError("Enter a name or an agency.")
        return attrs


class ProfileListsMixin(serializers.Serializer):
    links = RowsField(child=LinkSerializer())
    emergency_contacts = RowsField(child=EmergencyContactSerializer())
    representation = RowsField(child=RepresentativeSerializer())


class InfluencerNoteSerializer(serializers.ModelSerializer):
    author_name = serializers.SerializerMethodField()

    class Meta:
        model = InfluencerNote
        fields = ["id", "influencer", "body", "author_name", "created_at", "updated_at"]
        extra_kwargs = {"body": {"error_messages": {"blank": "Write a note first."}}}

    def get_author_name(self, note):
        return note.author.get_full_name() if note.author else None


class TravelArrangementSerializer(serializers.ModelSerializer):
    kind_display = serializers.CharField(source="get_kind_display", read_only=True)

    class Meta:
        model = TravelArrangement
        fields = [
            "id",
            "influencer",
            "kind",
            "kind_display",
            "provider",
            "reference",
            "confirmation",
            "depart_location",
            "arrive_location",
            "starts_at",
            "ends_at",
            "notes",
        ]

    def validate(self, attrs):
        starts = attrs.get("starts_at", getattr(self.instance, "starts_at", None))
        ends = attrs.get("ends_at", getattr(self.instance, "ends_at", None))
        if starts and ends and ends < starts:
            raise serializers.ValidationError({"ends_at": "This can't be before the start."})
        return attrs


class InfluencerEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = Event
        fields = ["id", "title", "start", "end", "all_day", "location"]


class InfluencerListSerializer(serializers.ModelSerializer):
    platform_display = serializers.CharField(source="get_platform_display", read_only=True)
    talent_label = serializers.CharField(read_only=True)
    # Their user type, whether or not they have a login.
    role_display = serializers.CharField(read_only=True)
    show_name = serializers.CharField(source="show.name", read_only=True, default=None)

    class Meta:
        model = Influencer
        fields = [
            "id",
            "name",
            "talent_type",
            "talent_type_other",
            "talent_label",
            "role_display",
            "handle",
            "platform",
            "platform_display",
            "photo",
            "show",
            "show_name",
            "season",
            "week",
            "is_active",
        ]
        read_only_fields = ["photo"]
        extra_kwargs = {
            "season": {"error_messages": {"invalid": "Enter a whole number."}},
            "week": {"error_messages": {"invalid": "Enter a whole number."}},
        }

    def validate(self, attrs):
        # "Other" keeps its description; any other type clears it.
        talent_type = attrs.get("talent_type", getattr(self.instance, "talent_type", None))
        if talent_type != Influencer.TalentType.OTHER:
            attrs["talent_type_other"] = ""
        return super().validate(attrs)


class InfluencerRowSerializer(InfluencerListSerializer):
    """A row in the roster table: the summary plus contact details and counts
    (annotated by the view)."""

    travel_count = serializers.IntegerField(read_only=True)
    next_travel_at = serializers.DateTimeField(read_only=True, allow_null=True)
    next_event_at = serializers.DateTimeField(read_only=True, allow_null=True)

    class Meta(InfluencerListSerializer.Meta):
        fields = InfluencerListSerializer.Meta.fields + [
            "phone",
            "email",
            "agent_name",
            "travel_count",
            "next_travel_at",
            "next_event_at",
        ]


class InfluencerSerializer(ProfileListsMixin, InfluencerListSerializer):
    """Full profile, with notes, travel and upcoming schedule."""

    notes = InfluencerNoteSerializer(many=True, read_only=True)
    travel = TravelArrangementSerializer(many=True, read_only=True)
    upcoming_events = serializers.SerializerMethodField()

    class Meta(InfluencerListSerializer.Meta):
        fields = InfluencerListSerializer.Meta.fields + [
            "phone",
            "email",
            "address",
            "agent_name",
            "agent_phone",
            "agent_email",
            "travel_needs",
            "lodging_needs",
            "needs",
            "allergies",
            "food_allergies",
            "dietary_preferences",
            "disabilities",
            "bio",
            "links",
            "emergency_contacts",
            "representation",
            "notes",
            "travel",
            "upcoming_events",
        ]

    # As for the crew's own, only managers see these.
    MANAGER_FIELDS = ("emergency_contacts", "disabilities")

    def to_representation(self, influencer):
        data = super().to_representation(influencer)
        viewer = getattr(self.context.get("request"), "user", None)
        if not (viewer and viewer.is_manager_level):
            for field in self.MANAGER_FIELDS:
                data.pop(field, None)
        return data

    def get_upcoming_events(self, influencer):
        events = influencer.events.filter(end__gte=timezone.now()).order_by("start")[:20]
        return InfluencerEventSerializer(events, many=True).data

    def validate_name(self, name):
        name = name.strip()
        existing = Influencer.objects.filter(name__iexact=name)
        if self.instance is not None:
            existing = existing.exclude(pk=self.instance.pk)
        if existing.exists():
            raise serializers.ValidationError("An influencer with this name is already on the roster.")
        return name

    def validate_handle(self, handle):
        return handle.strip().lstrip("@")


class InfluencerPhotoSerializer(serializers.ModelSerializer):
    photo = serializers.ImageField(required=True)

    class Meta:
        model = Influencer
        fields = ["photo"]
