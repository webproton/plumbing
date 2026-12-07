from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("orders", "0016_order_channel_payment_method"),
    ]

    operations = [
        migrations.AddField(
            model_name="orderitem",
            name="regular_price",
            field=models.DecimalField(
                blank=True, decimal_places=2, max_digits=12, null=True, verbose_name="Цена до скидки для своих"
            ),
        ),
    ]
