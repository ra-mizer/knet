import secrets
import shutil
from datetime import timedelta

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.http import content_disposition_header
from django.utils.dateparse import parse_date, parse_datetime
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from accounts.permissions import IsManagerLevel
from announcements.models import Announcement
from challenges.models import Challenge
from core.models import ProductionSettings
from core.views import WeatherView
from culinary.models import MenuItem
from influencers.models import Influencer, TravelArrangement
from schedule.models import Event
from tasks.models import Task
from tasks.onboarding import add_starter_tasks

from . import delivery, instagram
from .access import CanSeeTalentMedia, CrewReadManagersDelete, IsActiveTalent
from .files import CHUNK_BYTES, file_response
from .models import TalentEvent, TalentFile, TalentMedia, TalentMessage, TalentStats
from .pictures import clear_profile_picture, set_profile_picture
from .serializers import (
    NewMediaSerializer,
    NewTalentSerializer,
    PortalAnnouncementSerializer,
    PortalMenuItemSerializer,
    PortalMessageSerializer,
    PortalProfileSerializer,
    PortalTaskSerializer,
    PortalTravelSerializer,
    TalentEventSerializer,
    TalentFileSerializer,
    TalentLoginSerializer,
    TalentMediaSerializer,
    TalentMessageSerializer,
    TalentRosterSerializer,
    TalentShowSerializer,
    TalentStatsSerializer,
)

HISTORY_LIMIT = 100

# Uploads stop before the disk is full, since other uploads share it.
MIN_FREE_BYTES = 200 * 1024 * 1024
# An upload that hasn't finished by then never will.
ABANDONED_AFTER = timedelta(days=1)


def _window(params):
    """The ?start=<iso>&end=<iso> window, or None when neither is given."""
    if not (params.get("start") or params.get("end")):
        return None
    try:
        start, end = parse_datetime(params.get("start") or ""), parse_datetime(params.get("end") or "")
    except ValueError:
        start = end = None
    if not (start and end) or timezone.is_naive(start) or timezone.is_naive(end):
        raise ValidationError("Both start and end must be ISO date-times with a time zone.")
    return start, end


# Directors, Assistants and Site Managers


class TalentEventViewSet(viewsets.ModelViewSet):
    """The talent calendar, for the people who run it. ?start=<iso>&end=<iso> limits it."""

    serializer_class = TalentEventSerializer
    permission_classes = [IsManagerLevel]

    def get_queryset(self):
        events = TalentEvent.objects.prefetch_related("influencers")
        window = _window(self.request.query_params)
        return events.filter(start__lt=window[1], end__gt=window[0]) if window else events

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)


class TalentMessageViewSet(mixins.CreateModelMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    """Texts to talent: send one, and see who each went to. They can't be edited
    or unsent, since they've already reached people."""

    serializer_class = TalentMessageSerializer
    permission_classes = [IsManagerLevel]

    def get_queryset(self):
        return TalentMessage.objects.select_related("sent_by").prefetch_related("recipients__influencer")

    def list(self, request, *args, **kwargs):
        return Response(self.get_serializer(self.get_queryset()[:HISTORY_LIMIT], many=True).data)

    def perform_create(self, serializer):
        with transaction.atomic():
            delivery.send(serializer.save(sent_by=self.request.user))


class TalentRosterViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Active talent and their portal logins. ?all=1 lists inactive talent too."""

    serializer_class = TalentRosterSerializer
    permission_classes = [IsManagerLevel]

    def get_queryset(self):
        talent = Influencer.objects.select_related("user", "show")
        if self.action == "list" and self.request.query_params.get("all") == "1":
            return talent
        return talent.filter(is_active=True)

    def create(self, request):
        """Adds someone new: their roster entry and their login, or neither."""
        details = NewTalentSerializer(data=request.data, context=self.get_serializer_context())
        details.is_valid(raise_exception=True)
        with transaction.atomic():
            return self._issue_login(details.save(), request.data)

    @action(detail=True, methods=["post", "delete"])
    def login(self, request, pk=None):
        """POST gives this person a login, or a new password if they have one. DELETE
        turns the login off. POST can also set their "show" and "season"."""
        influencer = self.get_object()
        if request.method == "DELETE":
            if influencer.user:
                influencer.user.is_active = False
                influencer.user.save()
            return Response(self.get_serializer(influencer).data)
        with transaction.atomic():
            if request.data.get("show"):
                details = TalentShowSerializer(influencer, data=request.data, partial=True)
                details.is_valid(raise_exception=True)
                details.save()
            return self._issue_login(influencer, request.data)

    def _issue_login(self, influencer, data):
        """Takes {"email", "password"}, both optional. A made-up password is in this
        answer only, to pass on."""
        created = influencer.user is None
        serializer = TalentLoginSerializer(
            data={
                # Once they have an account, only they change its email.
                "email": influencer.user.email if influencer.user else data.get("email") or influencer.email,
                **({"password": data["password"]} if data.get("password") else {}),
            }
        )
        serializer.is_valid(raise_exception=True)
        chosen = serializer.validated_data.get("password")
        password = chosen or secrets.token_urlsafe(9)
        with transaction.atomic():
            user = influencer.user or self._account_for(influencer, serializer.validated_data["email"])
            user.is_active = True
            # Also signs them out anywhere they were logged in.
            user.set_password(password)
            user.save()
            if created:
                influencer.user = user
                influencer.save(update_fields=["user", "updated_at"])
                add_starter_tasks(user)
        return Response(
            {**self.get_serializer(influencer).data, **({} if chosen else {"temporary_password": password})},
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )

    def _account_for(self, influencer, email):
        existing = User.objects.filter(email__iexact=email).first()
        if existing:
            # A talent account whose roster entry was deleted can be used again.
            if existing.is_talent and not hasattr(existing, "influencer"):
                return existing
            raise ValidationError({"email": ["Another account already uses this email."]})
        first_name, _, last_name = influencer.name.partition(" ")
        return User(email=email, first_name=first_name, last_name=last_name, role=User.Role.TALENT)


def _stats_for(influencer):
    """Their numbers for the show and season they're on now, or None."""
    return TalentStats.objects.filter(
        influencer=influencer, show_id=influencer.show_id, season=influencer.season
    ).first()


class TalentStatsView(APIView):
    """Rankings and stats for everyone active on a show. PUT a list of
    {"influencer", "rank", "votes", "challenge_wins"} to change some of them."""

    permission_classes = [IsManagerLevel]

    def get(self, request):
        rows = []
        for person in Influencer.objects.filter(is_active=True, show__isnull=False).select_related("show"):
            stats = _stats_for(person)
            rows.append(
                {
                    "influencer": person.pk,
                    "name": person.name,
                    "photo": person.photo.url if person.photo else None,
                    "show": person.show_id,
                    "show_name": person.show.name,
                    "season": person.season,
                    "week": person.week,
                    "rank": stats and stats.rank,
                    "votes": stats and stats.votes,
                    "challenge_wins": stats and stats.challenge_wins,
                }
            )
        return Response(rows)

    def put(self, request):
        serializer = TalentStatsSerializer(data=request.data, many=True)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            for row in serializer.validated_data:
                person = row.pop("influencer")
                TalentStats.objects.update_or_create(
                    influencer=person, show=person.show, season=person.season, defaults=row
                )
        return self.get(request)


class TalentMediaViewSet(
    mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet
):
    """What talent have sent in, for the media team."""

    serializer_class = TalentMediaSerializer
    permission_classes = [CanSeeTalentMedia]
    queryset = TalentMedia.objects.filter(is_complete=True).select_related("influencer", "downloaded_by")

    def get_queryset(self):
        person = self.request.query_params.get("influencer", "")
        return super().get_queryset().filter(influencer=person) if person.isdigit() else super().get_queryset()

    @action(detail=True, methods=["get"])
    def file(self, request, pk=None):
        """The file. ?download=1 also notes who first downloaded it."""
        media = self.get_object()
        response = file_response(request, media.file)
        if request.query_params.get("download") == "1" and media.downloaded_at is None:
            media.downloaded_at, media.downloaded_by = timezone.now(), request.user
            media.save(update_fields=["downloaded_at", "downloaded_by"])
        return response


def _send_file(request, item):
    """A profile file: shown, or saved with ?download=1."""
    response = file_response(request, item.file)
    if request.query_params.get("download") == "1":
        response["Content-Disposition"] = content_disposition_header(True, item.file_name)
    return response


class TalentFileViewSet(mixins.ListModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    """Documents and pictures on talent profiles, for the crew. ?influencer=<id> limits it."""

    serializer_class = TalentFileSerializer
    permission_classes = [CrewReadManagersDelete]

    def get_queryset(self):
        files = TalentFile.objects.all()
        if not self.request.user.is_manager_level:
            files = files.filter(managers_only=False)
        person = self.request.query_params.get("influencer", "")
        return files.filter(influencer=person) if person.isdigit() else files

    def perform_destroy(self, instance):
        _delete_file(instance)

    @action(detail=True, methods=["get"])
    def file(self, request, pk=None):
        return _send_file(request, self.get_object())


def _delete_file(item):
    """Deleting the picture they use as their profile picture takes that down too."""
    if item.is_profile_picture:
        clear_profile_picture(item.influencer)
    item.delete()


# The portal


class PortalView(APIView):
    permission_classes = [IsActiveTalent]

    @property
    def influencer(self):
        return self.request.user.influencer


class PortalOverviewView(PortalView):
    """Who's signed in, and the production's date and time zone."""

    def get(self, request):
        production = ProductionSettings.load()
        return Response(
            {
                "name": self.influencer.name,
                "production_name": production.name,
                "time_zone": production.time_zone,
                "today": timezone.localdate(),
            }
        )


class PortalCalendarView(PortalView):
    """This person's calendar: talent calendar items for them or for everyone,
    plus anything on the crew schedule that names them."""

    def get(self, request):
        window = _window(request.query_params)
        if window is None:
            raise ValidationError("Both start and end must be ISO date-times with a time zone.")
        start, end = window
        items = [
            self._row(event, "talent", event.description)
            for event in TalentEvent.objects.for_influencer(self.influencer).filter(start__lt=end, end__gt=start)
        ] + [
            # Crew schedule notes are written for the crew, so they're left out.
            self._row(event, "schedule", "")
            for event in Event.objects.filter(influencers=self.influencer).overlapping(start, end)
        ]
        items.sort(key=lambda row: (row["start"], row["title"]))
        return Response(items)

    def _row(self, event, source, description):
        return {
            "id": event.pk,
            "source": source,
            "title": event.title,
            "description": description,
            "start": event.start,
            "end": event.end,
            "all_day": event.all_day,
            "location": event.location,
        }


class PortalMenuView(PortalView):
    """The menu. ?start=YYYY-MM-DD&end=YYYY-MM-DD, both included."""

    def get(self, request):
        try:
            start = parse_date(request.query_params.get("start") or "")
            end = parse_date(request.query_params.get("end") or "")
        except ValueError:
            start = end = None
        if not (start and end):
            raise ValidationError("Both start and end must be dates.")
        items = MenuItem.objects.filter(date__range=(start, end)).prefetch_related("ingredients")
        return Response(PortalMenuItemSerializer(items, many=True).data)


class PortalAnnouncementsView(PortalView):
    def get(self, request):
        announcements = Announcement.objects.for_talent().select_related("created_by")[:HISTORY_LIMIT]
        return Response(PortalAnnouncementSerializer(announcements, many=True).data)


class PortalMessagesView(PortalView):
    def get(self, request):
        messages = TalentMessage.objects.filter(recipients__influencer=self.influencer).select_related("sent_by")
        return Response(PortalMessageSerializer(messages[:HISTORY_LIMIT], many=True).data)


class PortalTaskViewSet(mixins.ListModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet):
    """Tasks given to this person. They can only change the status."""

    serializer_class = PortalTaskSerializer
    permission_classes = [IsActiveTalent]
    http_method_names = ["get", "patch", "head", "options"]

    def get_queryset(self):
        return Task.objects.filter(assigned_to=self.request.user).select_related("created_by")


class PortalWeatherView(WeatherView):
    permission_classes = [IsActiveTalent]


class PortalShowView(PortalView):
    """The show they're on, and their own ranking and stats."""

    def get(self, request):
        person, show = self.influencer, self.influencer.show
        if show is None:
            return Response({"show": None})
        stats = _stats_for(person)
        return Response(
            {
                "show": {
                    "name": show.name,
                    "description": show.description,
                    "status_display": show.get_status_display(),
                    "season": person.season,
                    "week": person.week,
                },
                "rank": stats and stats.rank,
                "cast_size": Influencer.objects.filter(is_active=True, show=show, season=person.season).count(),
                "votes": stats and stats.votes,
                "challenge_wins": stats and stats.challenge_wins,
                "challenges_played": Challenge.objects.filter(
                    show=show, participants=person, status=Challenge.Status.COMPLETE
                ).count(),
            }
        )


class PortalInstagramView(PortalView):
    def get(self, request):
        posts = instagram.latest_posts()
        return Response({"configured": posts is not None, "posts": posts or []})


class PortalMediaViewSet(
    mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet
):
    """The files this person has sent to the media team.

    Uploading: POST {"file_name", "size", "title", "notes"}, then POST each piece
    to <id>/chunk/ as {"offset", "chunk"}, in order, until "received" is the size."""

    serializer_class = TalentMediaSerializer
    permission_classes = [IsActiveTalent]

    def get_queryset(self):
        media = TalentMedia.objects.filter(influencer=self.request.user.influencer)
        return media if self.action == "chunk" else media.filter(is_complete=True).select_related("downloaded_by")

    def create(self, request):
        serializer = NewMediaSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        for abandoned in TalentMedia.objects.filter(
            is_complete=False, created_at__lt=timezone.now() - ABANDONED_AFTER
        ):
            abandoned.delete()
        if shutil.disk_usage(settings.DATA_DIR).free - data["size"] < MIN_FREE_BYTES:
            raise ValidationError({"size": ["K-Net is out of room for this file. Please tell production."]})
        media = TalentMedia(
            influencer=request.user.influencer,
            title=data.get("title") or data["file_name"],
            notes=data.get("notes", ""),
            size=data["size"],
        )
        media.file.save(data["file_name"], ContentFile(b""))
        return Response({"id": media.pk, "chunk_size": CHUNK_BYTES}, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], parser_classes=[MultiPartParser])
    def chunk(self, request, pk=None):
        chunk = request.FILES.get("chunk")
        if chunk is None or chunk.size > CHUNK_BYTES:
            raise ValidationError({"chunk": ["Send a piece of the file."]})
        with transaction.atomic():
            media = self.get_queryset().select_for_update().filter(pk=self.get_object().pk).get()
            # A piece sent twice (after a dropped connection) isn't written twice:
            # the answer says where to carry on from.
            if not media.is_complete and str(request.data.get("offset")) == str(media.received):
                if media.received + chunk.size > media.size:
                    raise ValidationError({"chunk": ["That's more than the size of the file."]})
                with open(media.file.path, "r+b") as handle:
                    handle.seek(media.received)
                    handle.write(chunk.read())
                media.received += chunk.size
                media.is_complete = media.received == media.size
                media.save(update_fields=["received", "is_complete"])
        return Response({"received": media.received})

    @action(detail=True, methods=["get"])
    def file(self, request, pk=None):
        return file_response(request, self.get_object().file)

    def perform_destroy(self, instance):
        if instance.downloaded_at:
            raise PermissionDenied("The media team already has this file. Ask them if you need it taken down.")
        instance.delete()


class PortalProfileView(PortalView):
    """Their own profile: the same roster entry the crew sees."""

    def get(self, request):
        return Response(PortalProfileSerializer(self.influencer, context={"request": request}).data)

    def patch(self, request):
        serializer = PortalProfileSerializer(
            self.influencer, data=request.data, partial=True, context={"request": request}
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class PortalTravelViewSet(viewsets.ModelViewSet):
    """Their travel. They see lodging too, but only production changes it."""

    serializer_class = PortalTravelSerializer
    permission_classes = [IsActiveTalent]

    def get_queryset(self):
        return TravelArrangement.objects.filter(influencer=self.request.user.influencer)

    def _check_can_change(self, travel):
        if travel.kind == TravelArrangement.Kind.HOTEL:
            raise PermissionDenied("Production books your lodging. Ask them to change it.")

    def perform_create(self, serializer):
        serializer.save(influencer=self.request.user.influencer)

    def perform_update(self, serializer):
        self._check_can_change(serializer.instance)
        serializer.save()

    def perform_destroy(self, instance):
        self._check_can_change(instance)
        instance.delete()


class PortalFileViewSet(
    mixins.CreateModelMixin, mixins.ListModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet
):
    """Documents they give production, and up to three pictures."""

    serializer_class = TalentFileSerializer
    permission_classes = [IsActiveTalent]
    parser_classes = [MultiPartParser]

    def get_queryset(self):
        return TalentFile.objects.filter(influencer=self.request.user.influencer)

    def perform_create(self, serializer):
        kind = serializer.validated_data["kind"]
        if (
            kind == TalentFile.Kind.PICTURE
            and self.get_queryset().filter(kind=kind).count() >= TalentFile.MAX_PICTURES
        ):
            raise ValidationError({"file": [f"You can have {TalentFile.MAX_PICTURES} pictures. Delete one first."]})
        serializer.save(influencer=self.request.user.influencer)

    @action(detail=True, methods=["get"])
    def file(self, request, pk=None):
        return _send_file(request, self.get_object())

    def perform_destroy(self, instance):
        _delete_file(instance)

    @action(detail=True, methods=["post", "delete"], url_path="profile-picture")
    def profile_picture(self, request, pk=None):
        """POST shows this picture for them across K-Net; DELETE stops."""
        picture = get_object_or_404(self.get_queryset(), pk=pk, kind=TalentFile.Kind.PICTURE)
        if request.method == "POST":
            with picture.file.open("rb") as handle:
                set_profile_picture(picture.influencer, handle, picture)
        elif picture.is_profile_picture:
            clear_profile_picture(picture.influencer)
        picture.refresh_from_db()
        return Response(self.get_serializer(picture).data)
