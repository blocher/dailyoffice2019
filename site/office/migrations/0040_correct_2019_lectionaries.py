from django.db import migrations

from office.migrations._lectionary_2019_0040 import forward


class Migration(migrations.Migration):
    dependencies = [
        ("office", "0039_tts_generation"),
        ("churchcal", "0016_commemoration_ai_generation_instructions"),
        ("psalter", "0011_psalmverse_section_heading"),
    ]
    operations = [migrations.RunPython(forward, migrations.RunPython.noop)]
