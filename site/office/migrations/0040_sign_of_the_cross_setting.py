from django.db import migrations
from django.db.models import Max

NAME = "sign_of_the_cross"


def forward(apps, schema_editor):
    database = schema_editor.connection.alias
    Setting = apps.get_model("office", "Setting")
    Option = apps.get_model("office", "SettingOption")
    settings = Setting.objects.using(database)
    if settings.filter(name=NAME).exists():
        return
    # Append to the share-link string and to the end of the additional Daily Office settings,
    # so existing links and saved preferences keep their meaning.
    last = settings.aggregate(value=Max("setting_string_order"))["value"]
    display = settings.filter(site=1, setting_type=2).aggregate(value=Max("order"))["value"]
    setting = settings.create(
        name=NAME,
        title="Sign of the Cross",
        description="Mark with ✠ the places where it is customary to make the sign of the cross.",
        site=1,
        setting_type=2,
        order=(display or 0) + 1,
        setting_string_order=0 if last is None else last + 1,
    )
    # The first option is the default.
    for order, (name, value, abbreviation, description) in enumerate(
        [
            ("Hide", "hide", "A", "Don't mark the sign of the cross"),
            ("Show", "show", "B", "Mark with ✠ the places where it is customary to make the sign of the cross"),
        ]
    ):
        Option.objects.using(database).create(
            setting=setting,
            order=order,
            name=name,
            value=value,
            abbreviation=abbreviation,
            description=description,
        )


def backward(apps, schema_editor):
    Setting = apps.get_model("office", "Setting")
    Setting.objects.using(schema_editor.connection.alias).filter(name=NAME).delete()


class Migration(migrations.Migration):
    dependencies = [("office", "0039_tts_generation")]
    operations = [migrations.RunPython(forward, backward)]
