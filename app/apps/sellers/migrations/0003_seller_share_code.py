from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("sellers", "0002_alter_seller_options_alter_shop_options")]

    operations = [
        migrations.AddField(
            model_name="seller",
            name="share_code",
            field=models.CharField(blank=True, editable=False, max_length=9, null=True, unique=True),
        ),
    ]
