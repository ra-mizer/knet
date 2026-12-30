"""Keeps talent logins inside the Talent Portal."""

from django.http import JsonResponse
from rest_framework.permissions import SAFE_METHODS, BasePermission

# The only parts of the API a talent login can reach. Everything else, now and
# later, is refused unless it's added here.
TALENT_API_PREFIXES = (
    "/api/auth/",  # Logging in and out, and their own account.
    "/api/talent-portal/",
    "/api/support/",  # The Contact page.
    # Public without a login.
    "/api/health/",
    "/api/investors/",
)


class TalentGateMiddleware:
    """Refuses talent logins everywhere in the API but their own pages. Most
    endpoints let any signed-in person read, so this is checked before any of
    them rather than one by one."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        path = request.path_info
        if (
            path.startswith("/api/")
            and not path.startswith(TALENT_API_PREFIXES)
            and request.user.is_authenticated
            and request.user.is_talent
        ):
            return JsonResponse({"detail": "This part of K-Net is for the crew."}, status=403)
        return self.get_response(request)


class CrewReadManagersDelete(BasePermission):
    """All crew can look; Directors, Assistants and Site Managers can also change it."""

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated) or user.is_talent:
            return False
        return request.method in SAFE_METHODS or user.is_manager_level


class CanSeeTalentMedia(BasePermission):
    """The media team, and Directors, Assistants and Site Managers."""

    message = "Talent media is for the media team."

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.can_see_talent_media)


class IsActiveTalent(BasePermission):
    """Talent logins only (not Directors or Site Managers), while they're active on the roster."""

    message = "The Talent Portal is only for cast and talent on the current project."

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated and user.is_talent):
            return False
        influencer = getattr(user, "influencer", None)
        return influencer is not None and influencer.is_active
