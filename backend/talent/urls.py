from django.urls import path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
# For Directors, Assistants and Site Managers.
router.register("talent/events", views.TalentEventViewSet, basename="talent-event")
router.register("talent/messages", views.TalentMessageViewSet, basename="talent-message")
router.register("talent/roster", views.TalentRosterViewSet, basename="talent-roster")
# For the media team too.
router.register("talent/media", views.TalentMediaViewSet, basename="talent-media")
# For all crew.
router.register("talent/files", views.TalentFileViewSet, basename="talent-file")
# For talent (see access.TalentGateMiddleware).
router.register("talent-portal/tasks", views.PortalTaskViewSet, basename="talent-portal-task")
router.register("talent-portal/media", views.PortalMediaViewSet, basename="talent-portal-media")
router.register("talent-portal/travel", views.PortalTravelViewSet, basename="talent-portal-travel")
router.register("talent-portal/files", views.PortalFileViewSet, basename="talent-portal-file")

urlpatterns = [
    path("talent/stats/", views.TalentStatsView.as_view(), name="talent-stats"),
    path("talent-portal/weather/", views.PortalWeatherView.as_view(), name="talent-portal-weather"),
    path("talent-portal/profile/", views.PortalProfileView.as_view(), name="talent-portal-profile"),
    path("talent-portal/show/", views.PortalShowView.as_view(), name="talent-portal-show"),
    path("talent-portal/instagram/", views.PortalInstagramView.as_view(), name="talent-portal-instagram"),
    path("talent-portal/overview/", views.PortalOverviewView.as_view(), name="talent-portal-overview"),
    path("talent-portal/calendar/", views.PortalCalendarView.as_view(), name="talent-portal-calendar"),
    path("talent-portal/menu/", views.PortalMenuView.as_view(), name="talent-portal-menu"),
    path("talent-portal/announcements/", views.PortalAnnouncementsView.as_view(), name="talent-portal-announcements"),
    path("talent-portal/messages/", views.PortalMessagesView.as_view(), name="talent-portal-messages"),
    *router.urls,
]
