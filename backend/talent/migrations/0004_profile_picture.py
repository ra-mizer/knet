from django.db import migrations, models


def use_account_pictures(apps, schema_editor):
    """Talent with a picture on their Account page and none on the roster: use it for both.
    The file isn't copied, so the account lets go of it."""
    Influencer = apps.get_model("influencers", "Influencer")
    for person in Influencer.objects.filter(photo="", user__role="talent").exclude(user__profile_picture=""):
        person.photo = person.user.profile_picture.name
        person.save(update_fields=["photo"])
        person.user.profile_picture = ""
        person.user.save(update_fields=["profile_picture"])


class Migration(migrations.Migration):
    dependencies = [
        ("talent", "0003_files"),
        ("influencers", "0007_talent_profile"),
        ("accounts", "0017_media_team"),
    ]

    operations = [
        migrations.AddField(
            model_name="talentfile",
            name="is_profile_picture",
            field=models.BooleanField(default=False),
        ),
        migrations.RunPython(use_account_pictures, migrations.RunPython.noop),
    ]
