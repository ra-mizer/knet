from django.contrib import admin

from .models import TalentEvent, TalentFile, TalentMedia, TalentMessage, TalentMessageRecipient, TalentStats


@admin.register(TalentEvent)
class TalentEventAdmin(admin.ModelAdmin):
    list_display = ["title", "start", "end", "location"]
    search_fields = ["title", "location"]
    filter_horizontal = ["influencers"]


class RecipientInline(admin.TabularInline):
    model = TalentMessageRecipient
    extra = 0


@admin.register(TalentMessage)
class TalentMessageAdmin(admin.ModelAdmin):
    list_display = ["__str__", "sent_by", "to_everyone", "created_at"]
    inlines = [RecipientInline]


@admin.register(TalentStats)
class TalentStatsAdmin(admin.ModelAdmin):
    list_display = ["influencer", "show", "season", "rank", "votes", "challenge_wins"]
    list_filter = ["show", "season"]


@admin.register(TalentMedia)
class TalentMediaAdmin(admin.ModelAdmin):
    list_display = ["title", "influencer", "size", "is_complete", "downloaded_at", "created_at"]
    # Files arrive through the portal, and are opened through K-Net.
    readonly_fields = ["file", "size", "received", "is_complete"]

    def has_add_permission(self, request):
        return False

    def delete_queryset(self, request, queryset):
        for media in queryset:  # One by one, so the files go too.
            media.delete()


@admin.register(TalentFile)
class TalentFileAdmin(admin.ModelAdmin):
    list_display = ["__str__", "influencer", "kind", "managers_only", "created_at"]
    readonly_fields = ["file"]

    def has_add_permission(self, request):
        return False
