from django.db import migrations


def forward(apps, schema_editor):
    Setting = apps.get_model("office", "Setting")
    SettingOption = apps.get_model("office", "SettingOption")

    for setting in Setting.objects.filter(name="commemoration_info"):
        # "Off" stays last.
        SettingOption.objects.filter(setting=setting, value="off").update(order=3)
        SettingOption.objects.get_or_create(
            setting=setting,
            value="biography_links",
            defaults={
                "order": 2,
                "name": "Biography links",
                "description": "Links to biographies in the Episcopal Church's Lesser Feasts and Fasts "
                "and A Great Cloud of Witnesses, and in other collections, where available",
                "abbreviation": "D",
            },
        )


def backward(apps, schema_editor):
    SettingOption = apps.get_model("office", "SettingOption")
    SettingOption.objects.filter(setting__name="commemoration_info", value="biography_links").delete()
    SettingOption.objects.filter(setting__name="commemoration_info", value="off").update(order=2)


class Migration(migrations.Migration):
    dependencies = [("office", "0039_tts_generation")]
    operations = [migrations.RunPython(forward, backward)]
