from django.db import migrations, models


def turn_on(apps, schema_editor):
    # владелец (14.12): на сайте сразу «В наявності» на всех товарах
    apps.get_model("callback", "SiteSettings").objects.update(always_in_stock=True)


class Migration(migrations.Migration):
    dependencies = [("callback", "0006_contacts_viber_bot")]

    operations = [
        migrations.AddField(
            model_name="sitesettings",
            name="always_in_stock",
            field=models.BooleanField(
                default=False,
                help_text="Включено — на сайте нет «Немає в наявності», заказать можно любой товар (без остатка — под заказ).",
                verbose_name="Всі товари «В наявності»",
            ),
        ),
        migrations.RunPython(turn_on, migrations.RunPython.noop),
    ]
