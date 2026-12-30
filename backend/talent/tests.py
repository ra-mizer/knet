import tempfile
from datetime import timedelta
from io import BytesIO
from pathlib import Path
from unittest import mock

from django.core.files.storage import FileSystemStorage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.urls import get_resolver
from django.utils import timezone
from PIL import Image
from rest_framework.test import APITestCase

from accounts.models import User
from accounts.tests import make_user
from announcements.models import Announcement
from challenges.models import Challenge
from culinary.models import Ingredient, MenuItem
from influencers.models import Influencer, InfluencerNote, TravelArrangement
from notifications import slack
from notifications.tests import SLACK_SETTINGS, InlineExecutor
from schedule.models import Event
from shows.models import Show
from tasks.models import Task

from .access import TALENT_API_PREFIXES
from .models import InstagramFeed, TalentEvent, TalentFile, TalentMedia, TalentMessage, TalentStats


def make_talent(name, email):
    user = make_user(email, User.Role.TALENT)
    return Influencer.objects.create(name=name, email=email, user=user)


def api_paths():
    """Every /api/ route, with its URL parameters filled in."""
    import re

    def walk(patterns, prefix=""):
        for pattern in patterns:
            route = prefix + str(pattern.pattern)
            if hasattr(pattern, "url_patterns"):
                yield from walk(pattern.url_patterns, route)
            else:
                yield route

    for route in walk(get_resolver().url_patterns):
        if not route.startswith("api/") or "format" in route:
            continue
        path = re.sub(r"\(\?P<\w+>(?:[^()]|\([^()]*\))*\)|<[^>]+>", "1", route)
        yield "/" + path.replace("^", "").replace("$", "").replace("\\", "").replace("/?", "/")


# force_login rather than force_authenticate: the gate is middleware, so it only
# runs for real sessions.
class TalentGateTests(APITestCase):
    def setUp(self):
        self.ava = make_talent("Ava Star", "ava@test.com")

    def test_talent_is_refused_everywhere_outside_the_portal(self):
        self.client.force_login(self.ava.user)
        checked = 0
        for path in api_paths():
            if path.startswith(TALENT_API_PREFIXES):
                continue
            for method in ("get", "post", "patch", "delete"):
                response = getattr(self.client, method)(path)
                self.assertEqual(response.status_code, 403, f"{method} {path}")
                self.assertIn("for the crew", response.json()["detail"], f"{method} {path}")
            checked += 1
        self.assertGreater(checked, 50)  # So an empty route list can't pass.

    def test_nobody_else_can_open_the_portal(self):
        paths = [path for path in api_paths() if path.startswith("/api/talent-portal/")]
        self.assertGreaterEqual(len(paths), 7)
        for role in (User.Role.SITE_MANAGER, User.Role.DIRECTOR, User.Role.ASSISTANT, User.Role.STAFF):
            self.client.force_login(make_user(f"{role}@test.com", role))
            for path in paths:
                self.assertEqual(self.client.get(path).status_code, 403, f"{role} {path}")
        self.client.logout()
        for path in paths:
            self.assertEqual(self.client.get(path).status_code, 403, path)

    def test_portal_closes_when_they_leave_the_roster(self):
        self.client.force_login(self.ava.user)
        self.assertEqual(self.client.get("/api/talent-portal/overview/").data["name"], "Ava Star")
        self.ava.is_active = False
        self.ava.save()
        self.assertEqual(self.client.get("/api/talent-portal/overview/").status_code, 403)
        self.ava.delete()
        self.assertEqual(self.client.get("/api/talent-portal/overview/").status_code, 403)

    def test_talent_cannot_open_the_admin(self):
        self.client.force_login(self.ava.user)
        self.assertEqual(self.client.get("/admin/").status_code, 302)

    def test_staff_cannot_use_the_manager_side(self):
        self.client.force_login(make_user("staff@test.com", User.Role.STAFF))
        for path in ("/api/talent/events/", "/api/talent/messages/", "/api/talent/roster/"):
            self.assertEqual(self.client.get(path).status_code, 403, path)
            self.assertEqual(self.client.post(path, {}).status_code, 403, path)

    def test_talent_logins_stay_off_crew_lists(self):
        self.ava.user.food_allergies = "Peanuts"
        self.ava.user.save()
        self.client.force_login(make_user("dir@test.com", User.Role.DIRECTOR))
        for path in ("/api/users/", "/api/staff-manager/staff/", "/api/finance/payroll/", "/api/culinary/food-allergies/"):
            response = self.client.get(path)
            self.assertEqual(response.status_code, 200, path)
            self.assertNotIn("ava@test.com", response.content.decode(), path)
        self.assertEqual(self.client.get("/api/culinary/food-allergies/").data["people"], [])

    def test_nobody_can_assign_the_talent_role(self):
        self.client.force_login(make_user("boss@test.com", User.Role.SITE_MANAGER))
        staff = make_user("staff@test.com", User.Role.STAFF)
        response = self.client.patch(f"/api/users/{staff.pk}/", {"role": "talent"}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_talent_cannot_change_their_own_role(self):
        self.client.force_login(self.ava.user)
        self.client.patch("/api/auth/me/", {"role": "director"}, format="json")
        self.ava.user.refresh_from_db()
        self.assertEqual(self.ava.user.role, User.Role.TALENT)


class PortalTests(APITestCase):
    def setUp(self):
        self.ava = make_talent("Ava Star", "ava@test.com")
        self.ben = make_talent("Ben Bright", "ben@test.com")
        self.client.force_login(self.ava.user)
        self.start = timezone.now()
        self.end = self.start + timedelta(hours=2)

    def window(self):
        return {
            "start": (self.start - timedelta(days=1)).isoformat(),
            "end": (self.start + timedelta(days=1)).isoformat(),
        }

    def test_calendar_has_only_their_items(self):
        TalentEvent.objects.create(title="Everyone", start=self.start, end=self.end)
        TalentEvent.objects.create(title="Ava", start=self.start, end=self.end).influencers.set([self.ava, self.ben])
        TalentEvent.objects.create(title="Ben only", start=self.start, end=self.end).influencers.set([self.ben])
        later = self.start + timedelta(days=5)
        TalentEvent.objects.create(title="Next week", start=later, end=later)
        Event.objects.create(title="Crew call", start=self.start, end=self.end)
        shoot = Event.objects.create(title="Shoot", description="Crew notes", start=self.start, end=self.end)
        shoot.influencers.set([self.ava])
        response = self.client.get("/api/talent-portal/calendar/", self.window())
        self.assertEqual([row["title"] for row in response.data], ["Ava", "Everyone", "Shoot"])
        self.assertNotIn("Crew notes", response.content.decode())

    def test_calendar_needs_a_valid_window(self):
        for params in ({}, {"start": "x", "end": "y"}, {"start": "2026-13-45T00:00Z", "end": "2026-01-01T00:00Z"}):
            self.assertEqual(self.client.get("/api/talent-portal/calendar/", params).status_code, 400, params)

    def test_menu_leaves_out_kitchen_notes(self):
        today = timezone.localdate()
        item = MenuItem.objects.create(name="Chili", date=today, notes="Ben is allergic")
        Ingredient.objects.create(menu_item=item, name="Beans")
        MenuItem.objects.create(name="Old", date=today - timedelta(days=9))
        response = self.client.get("/api/talent-portal/menu/", {"start": today, "end": today})
        self.assertEqual([(row["name"], row["ingredients"]) for row in response.data], [("Chili", ["Beans"])])
        self.assertNotIn("allergic", response.content.decode())
        self.assertEqual(self.client.get("/api/talent-portal/menu/").status_code, 400)

    def test_tasks_are_their_own_and_only_the_status_changes(self):
        mine = Task.objects.create(title="Sign release", assigned_to=self.ava.user)
        other = Task.objects.create(title="Ben's", assigned_to=self.ben.user)
        self.assertEqual([t["title"] for t in self.client.get("/api/talent-portal/tasks/").data], ["Sign release"])
        response = self.client.patch(
            f"/api/talent-portal/tasks/{mine.pk}/", {"status": "done", "title": "Changed"}, format="json"
        )
        self.assertEqual((response.data["status"], response.data["title"]), ("done", "Sign release"))
        response = self.client.patch(f"/api/talent-portal/tasks/{other.pk}/", {"status": "done"}, format="json")
        self.assertEqual(response.status_code, 404)

    def test_announcements_by_audience(self):
        for audience in Announcement.Audience.values:
            Announcement.objects.create(title=audience, audience=audience)
        seen = {a["title"] for a in self.client.get("/api/talent-portal/announcements/").data}
        self.assertEqual(seen, {"everyone", "talent"})
        self.client.force_login(make_user("staff@test.com", User.Role.STAFF))
        self.assertEqual({a["title"] for a in self.client.get("/api/announcements/").data}, {"everyone", "crew"})
        self.assertEqual({a["title"] for a in self.client.get("/api/dashboard/").data["announcements"]}, {"everyone", "crew"})
        self.client.force_login(make_user("dir@test.com", User.Role.DIRECTOR))
        self.assertEqual(len(self.client.get("/api/announcements/").data), 3)

    def test_messages_are_their_own_without_recipients(self):
        for body, person in (("For Ava", self.ava), ("For Ben", self.ben)):
            TalentMessage.objects.create(body=body).recipients.create(influencer=person)
        [message] = self.client.get("/api/talent-portal/messages/").data
        self.assertEqual(message["body"], "For Ava")
        self.assertNotIn("recipients", message)


@override_settings(SLACK_BOT_TOKEN="", SLACK_INVITE_URL="")
class ManagerTests(APITestCase):
    def setUp(self):
        self.client.force_login(make_user("dir@test.com", User.Role.DIRECTOR))
        self.ava = Influencer.objects.create(name="Ava Star", email="Ava@test.com")

    def login_url(self, influencer=None):
        return f"/api/talent/roster/{(influencer or self.ava).pk}/login/"

    def test_login_created_reset_and_turned_off(self):
        response = self.client.post(self.login_url(), {}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        first = response.data["temporary_password"]
        talent = self.client_class()
        self.assertEqual(
            talent.post("/api/auth/login/", {"email": "ava@test.com", "password": first}).data["role"], "talent"
        )
        self.assertEqual(talent.get("/api/talent-portal/overview/").status_code, 200)

        response = self.client.post(self.login_url(), {}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertNotEqual(response.data["temporary_password"], first)
        # A new password signs out the old session.
        self.assertEqual(talent.get("/api/talent-portal/overview/").status_code, 403)

        self.assertFalse(self.client.delete(self.login_url()).data["has_login"])
        response2 = talent.post(
            "/api/auth/login/", {"email": "ava@test.com", "password": response.data["temporary_password"]}
        )
        self.assertEqual(response2.status_code, 400)
        self.assertNotIn("temporary_password", self.client.get("/api/talent/roster/").data[0])

    def test_login_needs_an_email_nobody_else_uses(self):
        make_user("crew@test.com", User.Role.STAFF)
        self.assertEqual(self.client.post(self.login_url(), {"email": "Crew@test.com"}, format="json").status_code, 400)
        nameless = Influencer.objects.create(name="No Email")
        self.assertEqual(self.client.post(self.login_url(nameless), {}, format="json").status_code, 400)
        self.assertEqual(User.objects.get(email="crew@test.com").role, User.Role.STAFF)

    def test_login_reused_after_roster_entry_is_deleted(self):
        self.client.post(self.login_url(), {}, format="json")
        self.ava.delete()
        again = Influencer.objects.create(name="Ava Star", email="ava@test.com")
        self.assertEqual(self.client.post(self.login_url(again), {}, format="json").status_code, 201)

    def test_everyone_on_the_roster_is_a_talent_user_without_getting_an_account(self):
        Influencer.objects.create(name="Gone", is_active=False)
        accounts = User.objects.count()
        rows = self.client.get("/api/talent/roster/?all=1").data
        self.assertEqual(
            [(r["name"], r["role_display"], r["has_login"], r["login_email"]) for r in rows],
            [("Ava Star", "Talent", False, None), ("Gone", "Talent", False, None)],
        )
        self.assertEqual(len(self.client.get("/api/talent/roster/").data), 1)
        self.assertEqual(self.client.get(f"/api/influencers/{self.ava.pk}/").data["role_display"], "Talent")
        self.assertEqual(User.objects.count(), accounts)

    def test_new_talent_user_gets_roster_entry_and_login_together(self):
        show = Show.objects.create(name="Battle", description="A show")
        data = {"name": "Cy New", "talent_type": "singer", "show": show.pk, "season": 2, "email": "Cy@test.com", "password": "Chosen-Pass-2026!"}
        response = self.client.post("/api/talent/roster/", data, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertNotIn("temporary_password", response.data)
        cy = Influencer.objects.get(name="Cy New")
        self.assertEqual((cy.talent_type, cy.user.email, cy.user.role), ("singer", "cy@test.com", "talent"))
        self.assertEqual((cy.show, cy.season), (show, 2))
        self.assertTrue(cy.user.check_password("Chosen-Pass-2026!"))

        # Any problem adds nothing at all.
        for bad in (
            {"name": "Dee", "email": "cy@test.com"},
            {"name": "Dee", "email": "dee@test.com", "password": "short"},
            {"name": "Dee", "email": ""},
            {"name": "Dee"},
            {"name": "Ava Star", "email": "dee@test.com"},
        ):
            bad = {"show": show.pk, **bad}
            self.assertEqual(self.client.post("/api/talent/roster/", bad, format="json").status_code, 400, bad)
        # A show is needed; a season isn't.
        dee = {"name": "Dee", "email": "dee@test.com"}
        self.assertIn("show", self.client.post("/api/talent/roster/", dee, format="json").data)
        self.assertFalse(Influencer.objects.filter(name="Dee").exists())
        self.assertFalse(User.objects.filter(email="dee@test.com").exists())

    def test_calendar_items(self):
        now = timezone.now()
        data = {"title": "Fitting", "start": now, "end": now + timedelta(hours=1), "influencers": [self.ava.pk]}
        response = self.client.post("/api/talent/events/", data, format="json")
        self.assertEqual(response.data["influencer_names"], ["Ava Star"])
        response = self.client.patch(f"/api/talent/events/{response.data['id']}/", {"end": now - timedelta(hours=1)}, format="json")
        self.assertEqual(response.status_code, 400)
        # It never reaches the crew's schedule.
        self.assertEqual(self.client.get("/api/events/").data, [])

    def test_text_without_slack_still_reaches_the_portal(self):
        response = self.client.post("/api/talent/messages/", {"body": "Hi", "to_everyone": True}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["recipients"][0]["slack_status"], "unavailable")

    def test_text_needs_words_and_people(self):
        for data in (
            {"body": " ", "to_everyone": True},
            {"body": "Hi"},
            {"body": "Hi", "influencers": []},
            {"body": "x" * 1001, "to_everyone": True},
        ):
            self.assertEqual(self.client.post("/api/talent/messages/", data, format="json").status_code, 400, data)
        self.assertEqual(TalentMessage.objects.count(), 0)


@override_settings(**SLACK_SETTINGS)
class SlackTextTests(APITestCase):
    def setUp(self):
        self.client.force_login(make_user("dir@test.com", User.Role.DIRECTOR))
        self.sent = []
        self.on_slack = {"ava@test.com": "UAVA", "nologin@test.com": "UNO", "broken@test.com": "UBAD"}
        for target, value in [("_executor", InlineExecutor()), ("connection", mock.Mock()), ("call", self.fake_call)]:
            patcher = mock.patch.object(slack, target, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def fake_call(self, method, payload, http_method="POST"):
        if method == "users.lookupByEmail":
            if payload["email"] not in self.on_slack:
                raise slack.SlackError("users.lookupByEmail: users_not_found")
            return {"ok": True, "user": {"id": self.on_slack[payload["email"]]}}
        if payload["channel"] == "UBAD":
            raise slack.SlackError("chat.postMessage: ratelimited")
        self.sent.append(payload)
        return {"ok": True}

    def send(self, **data):
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post("/api/talent/messages/", data, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        rows = self.client.get("/api/talent/messages/").data[0]["recipients"]
        return {row["name"]: row["slack_status"] for row in rows}

    def test_text_goes_only_to_active_talent_as_direct_messages(self):
        ava = make_talent("Ava", "ava@test.com")
        muted = make_talent("Muted", "muted@test.com")
        muted.user.slack_notifications = False
        muted.user.save()
        make_talent("Missing", "missing@test.com")
        Influencer.objects.create(name="Broken", email="broken@test.com")
        Influencer.objects.create(name="No login", email="nologin@test.com")
        Influencer.objects.create(name="No email")
        Influencer.objects.create(name="Gone", email="ava2@test.com", is_active=False)
        self.assertEqual(
            self.send(body="Van at <9am>", to_everyone=True),
            {
                "Ava": "sent",
                "Broken": "failed",
                "Missing": "not_found",
                "Muted": "muted",
                "No email": "not_found",
                "No login": "sent",
            },
        )
        self.assertEqual({m["channel"] for m in self.sent}, {"UAVA", "UNO"})
        self.assertIn("Van at &lt;9am&gt;", self.sent[0]["text"])
        ava.user.refresh_from_db()
        self.assertEqual(ava.user.slack_user_id, "UAVA")

    def test_text_to_picked_people(self):
        ava = make_talent("Ava", "ava@test.com")
        Influencer.objects.create(name="No login", email="nologin@test.com")
        self.assertEqual(self.send(body="Hi", influencers=[ava.pk, ava.pk]), {"Ava": "sent"})
        self.assertEqual([m["channel"] for m in self.sent], ["UAVA"])

    def test_talent_only_announcement_stays_out_of_the_crew_channel(self):
        for audience in ("talent", "everyone"):
            with self.captureOnCommitCallbacks(execute=True):
                self.client.post("/api/announcements/", {"title": audience, "audience": audience}, format="json")
        self.assertEqual(len(self.sent), 1)
        self.assertIn("everyone", self.sent[0]["text"])


class PortalHomeTests(APITestCase):
    def setUp(self):
        self.ava = make_talent("Ava Star", "ava@test.com")
        self.director = make_user("dir@test.com", User.Role.DIRECTOR)
        self.client.force_login(self.ava.user)

    def test_weather(self):
        self.assertEqual(self.client.get("/api/talent-portal/weather/").data, {"configured": False})

    def test_show_ranking_and_stats(self):
        self.assertEqual(self.client.get("/api/talent-portal/show/").data, {"show": None})
        show = Show.objects.create(name="Battle", description="A show")
        Influencer.objects.filter(pk=self.ava.pk).update(show=show, season=1, week=2)
        Influencer.objects.create(name="Bo", show=show, season=1)
        Influencer.objects.create(name="Gone", show=show, season=1, is_active=False)
        for status in ("complete", "planned"):
            challenge = Challenge.objects.create(
                name="Mud", description="Mud", date=timezone.localdate(), show=show, status=status
            )
            challenge.participants.add(self.ava)
        data = self.client.get("/api/talent-portal/show/").data
        self.assertEqual((data["rank"], data["votes"], data["cast_size"], data["challenges_played"]), (None, None, 2, 1))

        self.client.force_login(self.director)
        row = {"influencer": self.ava.pk, "rank": 1, "votes": 0, "challenge_wins": 3}
        for _ in range(2):  # Saving again changes the same row.
            self.assertEqual(self.client.put("/api/talent/stats/", [row], format="json").status_code, 200)
        self.assertEqual(TalentStats.objects.count(), 1)
        self.assertEqual(
            [(r["name"], r["rank"]) for r in self.client.get("/api/talent/stats/").data], [("Ava Star", 1), ("Bo", None)]
        )
        for bad in ({"rank": 0}, {"votes": -1}, {"influencer": Influencer.objects.get(name="Gone").pk}):
            self.assertEqual(self.client.put("/api/talent/stats/", [{**row, **bad}], format="json").status_code, 400)

        self.client.force_login(self.ava.user)
        data = self.client.get("/api/talent-portal/show/").data
        self.assertEqual((data["show"]["name"], data["show"]["week"]), ("Battle", 2))
        self.assertEqual((data["rank"], data["votes"], data["challenge_wins"]), (1, 0, 3))
        # Another season starts without numbers.
        Influencer.objects.filter(pk=self.ava.pk).update(season=2)
        self.assertIsNone(self.client.get("/api/talent-portal/show/").data["rank"])

    def test_stats_are_entered_by_managers_only(self):
        self.client.force_login(make_user("staff@test.com", User.Role.STAFF))
        self.assertEqual(self.client.put("/api/talent/stats/", [], format="json").status_code, 403)


class InstagramTests(APITestCase):
    URL = "/api/talent-portal/instagram/"

    def setUp(self):
        self.client.force_login(make_talent("Ava Star", "ava@test.com").user)

    def test_not_set_up(self):
        with override_settings(INSTAGRAM_ACCESS_TOKEN=""):
            self.assertEqual(self.client.get(self.URL).data, {"configured": False, "posts": []})

    @override_settings(INSTAGRAM_ACCESS_TOKEN="seed")
    def test_posts_are_kept_and_the_token_renewed(self):
        rows = [
            {"id": "1", "media_type": "IMAGE", "media_url": "https://i/1.jpg", "permalink": "https://ig/1"},
            {"id": "2", "media_type": "VIDEO", "media_url": "https://i/2.mp4", "permalink": "https://ig/2",
             "thumbnail_url": "https://i/2.jpg", "caption": "Hi"},
            {"id": "3", "media_type": "VIDEO", "media_url": "https://i/3.mp4", "permalink": "https://ig/3"},
        ]  # fmt: skip
        with mock.patch("talent.instagram._get", return_value={"data": rows}) as get:
            for _ in range(2):
                data = self.client.get(self.URL).data
            self.assertEqual(get.call_count, 1)
        self.assertEqual([p["image"] for p in data["posts"]], ["https://i/1.jpg", "https://i/2.jpg", None])
        self.assertNotIn("seed", str(data))

        # Instagram down: the last posts stay, and it isn't asked again right away.
        later = timezone.now() - timedelta(days=8)
        InstagramFeed.objects.update(checked_at=later, token_renewed_at=later)
        with mock.patch("talent.instagram._get", side_effect=OSError("token=seed")) as get:
            with self.assertLogs("talent.instagram", "WARNING") as logs:
                self.assertEqual(len(self.client.get(self.URL).data["posts"]), 3)
            self.client.get(self.URL)
            self.assertEqual(get.call_count, 2)
        self.assertNotIn("seed", str(logs.output))

        InstagramFeed.objects.update(checked_at=later)
        with mock.patch("talent.instagram._get", side_effect=[{"access_token": "newer"}, {"data": []}]) as get:
            self.client.get(self.URL)
        self.assertEqual(get.call_args.kwargs["access_token"], "newer")
        self.assertEqual(InstagramFeed.objects.get().token, "newer")


class TalentMediaTests(APITestCase):
    URL = "/api/talent-portal/media/"

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        settings = override_settings(PRIVATE_MEDIA_ROOT=Path(folder.name))
        settings.enable()
        self.addCleanup(settings.disable)
        # The field's storage was made when the app loaded.
        storage = mock.patch.object(
            TalentMedia._meta.get_field("file"), "storage", FileSystemStorage(location=folder.name)
        )
        storage.start()
        self.addCleanup(storage.stop)
        self.folder = Path(folder.name)
        self.ava = make_talent("Ava Star", "ava@test.com")
        self.media_manager = make_user("media@test.com", User.Role.STAFF)
        self.media_manager.is_media_team = True
        self.media_manager.save()
        self.client.force_login(self.ava.user)

    def stored(self):
        return [path for path in self.folder.rglob("*") if path.is_file()]

    def start(self, name="clip.mp4", size=10, **extra):
        return self.client.post(self.URL, {"file_name": name, "size": size, **extra}, format="json")

    def chunk(self, pk, offset, body):
        return self.client.post(
            f"{self.URL}{pk}/chunk/", {"offset": offset, "chunk": SimpleUploadedFile("c", body)}, format="multipart"
        )

    def upload(self, body=b"0123456789", **extra):
        pk = self.start(size=len(body), **extra).data["id"]
        self.assertEqual(self.chunk(pk, 0, body).data, {"received": len(body)})
        return pk

    def test_upload_in_pieces(self):
        pk = self.start(title="Pool day").data["id"]
        self.assertEqual(self.chunk(pk, 0, b"01234").data["received"], 5)
        self.assertEqual(self.chunk(pk, 0, b"01234").data["received"], 5)  # Sent again after a dropped connection.
        self.assertEqual(self.client.get(self.URL).data, [])
        self.assertEqual(self.chunk(pk, 5, b"567890").status_code, 400)
        self.assertEqual(self.chunk(pk, 5, b"56789").data["received"], 10)
        self.assertEqual([(m["title"], m["kind"]) for m in self.client.get(self.URL).data], [("Pool day", "video")])
        self.assertEqual(b"".join(self.client.get(f"{self.URL}{pk}/file/").streaming_content), b"0123456789")
        for asked, body, sent in (
            ("bytes=2-4", b"234", "bytes 2-4/10"),
            ("bytes=8-", b"89", "bytes 8-9/10"),
            ("bytes=-3", b"789", "bytes 7-9/10"),
        ):
            response = self.client.get(f"{self.URL}{pk}/file/", headers={"range": asked})
            self.assertEqual((response.status_code, response.content, response["Content-Range"]), (206, body, sent))
        response = self.client.get(f"{self.URL}{pk}/file/", headers={"range": "bytes=10-"})
        self.assertEqual(response.status_code, 416)

    def test_refused_uploads(self):
        for name, size in (("page.html", 5), ("pic.svg", 5), ("noext", 5), ("a.mp4", 0), ("a.mp4", 501 * 1024 * 1024)):
            self.assertEqual(self.start(name, size).status_code, 400, name)
        with mock.patch("talent.views.shutil.disk_usage", return_value=mock.Mock(free=1000)):
            self.assertEqual(self.start().status_code, 400)
        self.assertEqual(self.stored(), [])

    def test_a_path_in_the_file_name_stays_in_the_folder(self):
        self.assertIn(self.start("../../../evil.mp4").status_code, (201, 400))
        self.assertTrue(all("talent-media" in str(path) for path in self.stored()))

    def test_abandoned_uploads_are_cleared(self):
        self.start()
        TalentMedia.objects.update(created_at=timezone.now() - timedelta(days=2))
        self.upload()
        self.assertEqual((TalentMedia.objects.count(), len(self.stored())), (1, 1))

    def test_talent_see_only_their_own(self):
        pk = self.upload()
        self.client.force_login(make_talent("Bo", "bo@test.com").user)
        self.assertEqual(self.client.get(self.URL).data, [])
        for path in ("", "file/"):
            self.assertEqual(self.client.get(f"{self.URL}{pk}/{path}").status_code, 404)
        self.assertEqual(self.chunk(pk, 0, b"x").status_code, 404)
        self.assertEqual(self.client.delete(f"{self.URL}{pk}/").status_code, 404)

    def test_the_media_team_gets_it(self):
        pk = self.upload()
        for email, role, allowed in (
            ("s@test.com", User.Role.STAFF, False),
            ("d@test.com", User.Role.DIRECTOR, True),
        ):
            self.client.force_login(make_user(email, role))
            for path in ("", f"{pk}/file/"):
                response = self.client.get(f"/api/talent/media/{path}")
                response.close()  # Windows can't delete the file while it's open.
                self.assertEqual(response.status_code, 200 if allowed else 403)

        self.client.force_login(self.media_manager)
        self.assertEqual(self.client.get("/api/talent/media/").data[0]["influencer_name"], "Ava Star")
        self.client.get(f"/api/talent/media/{pk}/file/").close()
        self.assertIsNone(TalentMedia.objects.get().downloaded_at)
        self.client.get(f"/api/talent/media/{pk}/file/?download=1", headers={"range": "bytes=0-"})
        self.assertEqual(TalentMedia.objects.get().downloaded_by, self.media_manager)

        # Once they have it, only they can remove it.
        self.client.force_login(self.ava.user)
        self.assertEqual(self.client.delete(f"{self.URL}{pk}/").status_code, 403)
        self.client.force_login(self.media_manager)
        self.assertEqual(self.client.delete(f"/api/talent/media/{pk}/").status_code, 204)
        self.assertEqual(self.stored(), [])

    def test_a_file_in_use_still_leaves_the_list(self):
        pk = self.upload()
        with mock.patch.object(FileSystemStorage, "delete", side_effect=PermissionError("in use")):
            with self.assertLogs("talent.models", "WARNING"):
                self.assertEqual(self.client.delete(f"{self.URL}{pk}/").status_code, 204)
        self.assertEqual(self.client.get(self.URL).data, [])

    def test_talent_can_take_back_a_file(self):
        pk = self.upload()
        self.assertEqual(self.client.delete(f"{self.URL}{pk}/").status_code, 204)
        self.assertEqual(self.stored(), [])

    def test_nobody_puts_themselves_on_the_media_team(self):
        staff = make_user("s@test.com", User.Role.STAFF)
        self.client.force_login(staff)
        self.client.patch("/api/auth/me/", {"is_media_team": True, "title": "Media Manager"}, format="json")
        staff.refresh_from_db()
        self.assertEqual((staff.title, staff.is_media_team), ("Media Manager", False))
        self.client.force_login(make_user("d@test.com", User.Role.DIRECTOR))
        response = self.client.patch(f"/api/users/{staff.pk}/", {"is_media_team": True}, format="json")
        self.assertTrue(response.data["is_media_team"])


class ProfileFilesCase(APITestCase):
    PROFILE = "/api/talent-portal/profile/"
    TRAVEL = "/api/talent-portal/travel/"
    FILES = "/api/talent-portal/files/"

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        storage = mock.patch.object(
            TalentFile._meta.get_field("file"), "storage", FileSystemStorage(location=folder.name)
        )
        storage.start()
        self.addCleanup(storage.stop)
        self.folder = Path(folder.name)
        self.ava = make_talent("Ava Star", "ava@test.com")
        self.director = make_user("dir@test.com", User.Role.DIRECTOR)
        self.staff = make_user("staff@test.com", User.Role.STAFF)
        self.client.force_login(self.ava.user)

    def stored(self):
        return [path for path in self.folder.rglob("*") if path.is_file()]

    def add(self, name="form.pdf", body=b"%PDF", kind="document", **extra):
        return self.client.post(
            self.FILES, {"kind": kind, "file": SimpleUploadedFile(name, body), **extra}, format="multipart"
        )

    def picture(self):
        body = BytesIO()
        Image.new("RGB", (4, 4)).save(body, "PNG")
        return body.getvalue()


class PortalProfileTests(ProfileFilesCase):
    def test_what_they_enter_is_on_the_crews_profile(self):
        changes = {
            "bio": "Hi",
            "links": [{"label": "TikTok", "url": "tiktok.com/@ava"}],
            "emergency_contacts": [{"name": "Mom", "relationship": "Mother", "phone": "555-0100", "email": ""}],
            "representation": [{"name": "", "company": "CAA", "phone": "", "email": ""}],
            "disabilities": "Hard of hearing",
            "dietary_preferences": "Vegan",
            "phone": "555-0199",
        }
        response = self.client.patch(self.PROFILE, changes, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        changes["links"][0]["url"] = "https://tiktok.com/@ava"

        url = f"/api/influencers/{self.ava.pk}/"
        self.client.force_login(self.director)
        crew = self.client.get(url).data
        self.assertEqual({field: crew[field] for field in changes}, changes)
        # The other way round too.
        self.client.patch(url, {"bio": "Edited", "links": []}, format="json")
        kitchen = self.client.get("/api/culinary/food-allergies/").data["people"]
        self.assertEqual([(p["name"], p["dietary_preferences"]) for p in kitchen], [("Ava Star", "Vegan")])

        self.client.force_login(self.staff)
        crew = self.client.get(url).data
        self.assertEqual((crew["bio"], crew["links"], crew["dietary_preferences"]), ("Edited", [], "Vegan"))
        self.assertNotIn("disabilities", crew)
        self.assertNotIn("emergency_contacts", crew)

    def test_they_cannot_change_their_name_show_or_see_notes(self):
        InfluencerNote.objects.create(influencer=self.ava, body="Private")
        show = Show.objects.create(name="Battle", description="A show")
        data = self.client.patch(
            self.PROFILE, {"name": "X", "show": show.pk, "week": 9, "is_active": False}, format="json"
        ).data
        self.ava.refresh_from_db()
        self.assertEqual((self.ava.name, self.ava.show, self.ava.week, self.ava.is_active), ("Ava Star", None, None, True))
        self.assertNotIn("Private", str(data))

    def test_bad_rows_are_refused(self):
        for bad in (
            {"links": [{"label": "x", "url": "javascript://alert(1)"}]},
            {"links": [{"label": "x", "url": ""}]},
            {"links": [{"url": "a.com"}] * 11},
            {"links": "x"},
            {"emergency_contacts": [{"name": "Mom", "phone": ""}]},
            {"representation": [{"phone": "5"}]},
            {"emergency_contacts": [{"phone": "5"}]},
            {"links": ["x"]},
        ):
            response = self.client.patch(self.PROFILE, bad, format="json")
            self.assertEqual(response.status_code, 400, bad)
            self.assertIsInstance(next(iter(response.data.values()))[0], str)

    def test_travel(self):
        flight = self.client.post(self.TRAVEL, {"kind": "flight", "reference": "DL1"}, format="json")
        self.assertEqual(flight.status_code, 201)
        hotel = TravelArrangement.objects.create(influencer=self.ava, kind="hotel", provider="Crew Hotel")
        TravelArrangement.objects.create(influencer=Influencer.objects.create(name="Bo"), kind="flight")
        self.assertEqual(len(self.client.get(self.TRAVEL).data), 2)
        url = f"{self.TRAVEL}{flight.data['id']}/"
        self.assertEqual(self.client.patch(url, {"reference": "DL2"}, format="json").status_code, 200)
        self.assertEqual(self.client.patch(url, {"kind": "hotel"}, format="json").status_code, 400)
        self.assertEqual(self.client.patch(f"{self.TRAVEL}{hotel.pk}/", {"provider": "X"}, format="json").status_code, 403)
        self.assertEqual(self.client.delete(f"{self.TRAVEL}{hotel.pk}/").status_code, 403)
        self.client.force_login(self.staff)
        crew = self.client.get(f"/api/influencers/{self.ava.pk}/").data["travel"]
        self.assertEqual({t["reference"] for t in crew}, {"DL2", ""})

    def test_pictures(self):
        for _ in range(3):
            self.assertEqual(self.add("me.png", self.picture(), "picture").status_code, 201)
        self.assertEqual(self.add("me.png", self.picture(), "picture").status_code, 400)
        first = self.client.get(self.FILES).data[0]["id"]
        self.assertEqual(self.client.delete(f"{self.FILES}{first}/").status_code, 204)
        self.assertEqual(len(self.stored()), 2)
        for name, body in (("me.png", b"not a picture"), ("me.svg", b"<svg/>")):
            self.assertEqual(self.add(name, body, "picture").status_code, 400)

    def test_documents_and_who_sees_them(self):
        rider = self.add(title="Rider").data["id"]
        passport = self.add(title="Passport", managers_only=True).data["id"]
        self.assertEqual(self.add("page.html").status_code, 400)
        response = self.client.get(f"{self.FILES}{rider}/file/?download=1")
        self.assertIn("attachment", response["Content-Disposition"])
        response.close()

        crew = f"/api/talent/files/?influencer={self.ava.pk}"
        self.client.force_login(self.staff)
        self.assertEqual([f["title"] for f in self.client.get(crew).data], ["Rider"])
        self.assertEqual(self.client.get(f"/api/talent/files/{passport}/file/").status_code, 404)
        self.assertEqual(self.client.delete(f"/api/talent/files/{rider}/").status_code, 403)
        self.client.force_login(self.director)
        self.assertEqual(len(self.client.get(crew).data), 2)
        self.client.get(f"/api/talent/files/{passport}/file/").close()

        self.client.force_login(make_talent("Bo", "bo@test.com").user)
        self.assertEqual(self.client.get(self.FILES).data, [])
        self.assertEqual(self.client.get(f"{self.FILES}{rider}/file/").status_code, 404)

        # Taking someone off the roster takes their files too.
        self.ava.delete()
        self.assertEqual(self.stored(), [])

    def test_a_show_can_be_set_with_a_login(self):
        show = Show.objects.create(name="Battle", description="A show")
        bo = Influencer.objects.create(name="Bo")
        self.client.force_login(self.director)
        url = f"/api/talent/roster/{bo.pk}/login/"
        for body in ({"email": "ava@test.com", "show": show.pk}, {"email": "bo@test.com", "show": 999}):
            self.assertEqual(self.client.post(url, body, format="json").status_code, 400)
        bo.refresh_from_db()
        self.assertIsNone(bo.show)
        data = self.client.post(url, {"email": "bo@test.com", "show": show.pk, "season": 1}, format="json").data
        self.assertEqual((data["show_name"], data["season"], data["has_login"]), ("Battle", 1, True))


class ProfilePictureTests(ProfileFilesCase):
    """One picture of someone, wherever K-Net shows them."""

    def setUp(self):
        super().setUp()
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.public = Path(folder.name)
        settings = override_settings(MEDIA_ROOT=folder.name)
        settings.enable()
        self.addCleanup(settings.disable)
        self.show = Show.objects.create(name="Battle", description="A show")
        Influencer.objects.filter(pk=self.ava.pk).update(show=self.show, food_allergies="Nuts")

    def photos(self):
        return [path for path in self.public.rglob("*") if path.is_file()]

    def use(self, picture, method="post"):
        return getattr(self.client, method)(f"{self.FILES}{picture}/profile-picture/")

    def test_it_shows_everywhere(self):
        first = self.add("me.png", self.picture(), "picture").data
        self.assertFalse(first["is_profile_picture"])
        self.assertTrue(self.use(first["id"]).data["is_profile_picture"])
        self.assertEqual(len(self.photos()), 1)
        with Image.open(self.photos()[0]) as image:
            self.assertEqual(image.format, "JPEG")
        name = self.photos()[0].name
        self.assertIn(name, self.client.get("/api/auth/me/").data["profile_picture"])
        self.assertIn(name, self.client.get(self.PROFILE).data["photo"])

        self.client.force_login(self.director)
        task = {"title": "Pack", "assigned_to": self.ava.user.pk}
        self.assertEqual(self.client.post("/api/tasks/", task, format="json").status_code, 201)
        self.client.post("/api/talent/messages/", {"body": "Hi", "to_everyone": True}, format="json")
        for url in (
            "/api/influencers/",
            f"/api/influencers/{self.ava.pk}/",
            "/api/talent/roster/",
            "/api/talent/stats/",
            "/api/talent/messages/",
            "/api/culinary/food-allergies/",
            "/api/tasks/",
        ):
            with self.subTest(url):
                self.assertContains(self.client.get(url), name)

    def test_changing_and_removing_it(self):
        one = self.add("one.png", self.picture(), "picture").data["id"]
        two = self.add("two.png", self.picture(), "picture").data["id"]
        self.use(one)
        self.use(two)
        chosen = {f["id"]: f["is_profile_picture"] for f in self.client.get(self.FILES).data}
        self.assertEqual(chosen, {one: False, two: True})
        self.assertEqual(len(self.photos()), 1)
        # Deleting a different picture leaves it; deleting this one takes it down.
        self.client.delete(f"{self.FILES}{one}/")
        self.assertEqual(len(self.photos()), 1)
        self.client.delete(f"{self.FILES}{two}/")
        self.assertEqual(self.photos(), [])
        self.assertIsNone(self.client.get(self.PROFILE).data["photo"])

        three = self.add("three.png", self.picture(), "picture").data["id"]
        self.use(three)
        self.assertFalse(self.use(three, "delete").data["is_profile_picture"])
        self.assertIsNone(self.client.get("/api/auth/me/").data["profile_picture"])

    def test_the_account_page_and_the_crew_set_the_same_one(self):
        mine = self.add("me.png", self.picture(), "picture").data["id"]
        self.use(mine)
        upload = {"profile_picture": SimpleUploadedFile("new.png", self.picture())}
        account = self.client.post("/api/auth/me/picture/", upload, format="multipart")
        self.assertEqual(account.status_code, 200, account.data)
        self.assertFalse(self.client.get(self.FILES).data[0]["is_profile_picture"])
        self.assertIn(self.photos()[0].name, account.data["profile_picture"])
        self.client.force_login(self.director)
        crew = self.client.post(
            f"/api/influencers/{self.ava.pk}/photo/",
            {"photo": SimpleUploadedFile("crew.png", self.picture())},
            format="multipart",
        )
        self.assertIn(self.photos()[0].name, crew.data["photo"])
        self.assertEqual(len(self.photos()), 1)

    def test_only_their_own_pictures(self):
        document = self.add().data["id"]
        self.assertEqual(self.use(document).status_code, 404)
        mine = self.add("me.png", self.picture(), "picture").data["id"]
        self.client.force_login(make_talent("Bo", "bo@test.com").user)
        self.assertEqual(self.use(mine).status_code, 404)
        self.client.force_login(self.director)
        self.assertEqual(self.use(mine).status_code, 403)

    def test_location_is_left_out(self):
        exif = Image.Exif()
        exif[0x010F] = "PhoneMaker"
        body = BytesIO()
        Image.new("RGB", (2000, 1000)).save(body, "JPEG", exif=exif)
        self.use(self.add("me.jpg", body.getvalue(), "picture").data["id"])
        with Image.open(self.photos()[0]) as image:
            self.assertEqual((image.size, len(image.getexif())), ((800, 400), 0))
