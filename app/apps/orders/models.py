import uuid
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import models
from django.utils import timezone
from django.utils.translation import gettext_lazy as _
from model_utils import Choices

from app.apps.products.models import Product, ProductVariant

User = get_user_model()


class Cart(models.Model):
    customer = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="carts", verbose_name="customer", null=True
    )

    cart_uuid = models.UUIDField(
        default=uuid.uuid4,
        editable=False,
        unique=True,
    )
    created_at = models.DateTimeField(default=timezone.now, verbose_name="Creation date")  # Новое поле

    def calculate_total_price(self):
        """Текущая стоимость корзины (по актуальным ценам). Цена заказа фиксируется в OrderItem."""
        return sum((item.total_price for item in self.cart_items.select_related("variant")), Decimal("0"))

    def __str__(self):
        return f"Cart {self.id}"


class CartItems(models.Model):
    cart = models.ForeignKey(Cart, on_delete=models.CASCADE, related_name="cart_items", verbose_name="cart")
    product = models.ForeignKey(
        Product, on_delete=models.CASCADE, related_name="cart_items_product", verbose_name="items products"
    )
    quantity = models.PositiveIntegerField(verbose_name="quantity product")
    variant = models.ForeignKey(
        ProductVariant, on_delete=models.SET_NULL, null=True, blank=True, related_name="cart_items"
    )  # 👈 добавь это

    @property
    def total_price(self):
        if self.variant and self.variant.price:
            return self.variant.price * self.quantity
        return Decimal("0")

    def clean(self):
        # Custom validation to ensure product and cart relationships are valid
        if not self.product:
            raise ValidationError("A valid product must be associated with the cart item.")
        if not self.cart:
            raise ValidationError("A valid cart must be associated with the cart item.")


class Order(models.Model):
    """
    Модель Order:

    1. Для чего тут поле intent_id?
       Используется для хранения идентификатора, связанного с процессом оплаты или внешним API.

    2. Описание:
       - Создает заказ от клиента для обработки продавцом услуг.
       - Содержит информацию о получателе: ФИО, email, номер телефона для связи (опционально: Viber, Telegram, WhatsApp).
       - Адрес доставки: "Укрпочта", "Новая почта" или "Самовывоз".

    3. Основные функции:
       - Фиксирует дату создания заказа.
       - После прохождения всех проверок создается корзина и заказ.
       - Уведомление о создании заказа отправляется на email и в мессенджеры клиента.

    4. Информация в уведомлении:
       - Кто создал заказ.
       - Список позиций.
       - Общая сумма заказа.
       - Статус заказа.
       - Статус оплаты: оплачено или ожидает оплаты.

    5. Дополнительно:
       - Указываются реквизиты для оплаты на расчетный счет ФОПа.
       - Номер заказа, который необходимо указать при оплате.
       - Идентификатор заказа формируется из ID заказа и даты его создания.

    6. История заказов:
       - Пользователю доступен список всех его заказов с информацией о каждом из них.
    """

    # Типы доставки
    DELIVERY_CHOICES = Choices(("new_post", _("Новая Почта")), ("self_pickup", _("Самовывоз")))
    STATUS = Choices(
        ("in_processing", _("В обработке")),
        ("delivered", _("Доставлен")),
        ("delivering", _("Доставляется")),
        ("completed", _("Завершен")),
        ("canceled", _("Отмена")),
    )

    PAYMENT_STATUS = Choices(
        ("waiting_for_payment", _("Ожидание оплаты")),
        ("paid_for", _("Оплачено")),
        ("canceled", _("Отменен")),
        ("returned", _("Возврат")),
        ("returning", _("Возврат средств")),
    )

    PAYMENT_CHOICES = [
        ("full", _("Полная оплата")),
        ("partial", _("50% предоплата")),
    ]

    customer = models.ForeignKey(
        User, on_delete=models.SET_NULL, verbose_name="customer", related_name="orders", null=True, blank=True
    )
    cart = models.ForeignKey(Cart, on_delete=models.CASCADE, related_name="orders", verbose_name="cart")
    creation_date = models.DateTimeField(default=timezone.now, verbose_name=_("Creation date"))
    total_price = models.DecimalField(
        verbose_name=_("Total price"), max_digits=10, decimal_places=2, blank=True, null=True
    )
    status_order = models.CharField(
        max_length=50, choices=STATUS, verbose_name=_("Status order"), default=STATUS.in_processing
    )
    payment_status = models.CharField(
        max_length=50,
        choices=PAYMENT_STATUS,
        verbose_name=_("Payment status"),
        default=PAYMENT_STATUS.waiting_for_payment,
    )
    address = models.CharField(max_length=200, verbose_name="address delivery")
    phone_number = models.CharField(max_length=15, blank=True, null=True)
    customer_name = models.CharField(verbose_name="customer name", max_length=50)
    email = models.EmailField(verbose_name="email", blank=True, null=True)
    intent_id = models.CharField(max_length=255, unique=True, blank=True, null=True, verbose_name="intent id")
    comment = models.TextField(blank=True, null=True, verbose_name="User comment", max_length=500)
    # Атрибуты доставки, если выбрана "Новая Почта"
    city = models.CharField(max_length=100, blank=True, null=True, verbose_name="Город")

    department_number = models.CharField(max_length=20, blank=True, null=True, verbose_name="Номер отделения")
    # Атрибуты для самовывоза
    telegram = models.CharField(max_length=80, blank=True, null=True, verbose_name="Telegram")
    whatsapp = models.CharField(max_length=80, blank=True, null=True, verbose_name="WhatsApp")

    payment_type = models.CharField(max_length=10, choices=PAYMENT_CHOICES, default="full", verbose_name="Тип оплаты")

    manager = models.ForeignKey(
        User, on_delete=models.SET_NULL, related_name="managed_orders", verbose_name="Менеджер", null=True, blank=True
    )
    manager_note = models.TextField(blank=True, default="", verbose_name="Заметка менеджера")

    # Нова Пошта: город и отделение из справочника НП (Ref), ТТН и последний статус посылки
    np_city_ref = models.CharField(max_length=36, blank=True, default="")
    np_warehouse_ref = models.CharField(max_length=36, blank=True, default="")
    ttn = models.CharField("ТТН", max_length=20, blank=True, default="", db_index=True)
    ttn_ref = models.CharField(max_length=36, blank=True, default="")
    ttn_status = models.CharField("Статус посылки", max_length=255, blank=True, default="")
    ttn_status_code = models.CharField(max_length=10, blank=True, default="")
    ttn_updated_at = models.DateTimeField(null=True, blank=True)

    # Состояние товара по заказу (меняется только через app.apps.orders.services)
    STOCK_STATE = Choices(
        ("none", _("Не резервировался")),  # заказы до введения резервов
        ("reserved", _("Зарезервирован")),
        ("written_off", _("Списан со склада")),
        ("released", _("Резерв снят")),
    )
    stock_state = models.CharField(
        max_length=20, choices=STOCK_STATE, default=STOCK_STATE.none, verbose_name="Состояние товара"
    )
    # язык витрины при оформлении — на нём уходят письма покупателю
    language = models.CharField(max_length=5, default="uk", verbose_name="Язык покупателя")
    # откуда заказ: сайт, бот или продажа на точке (касса в кабинете продавца) — для статистики продаж
    CHANNEL = Choices(("site", _("Сайт")), ("bot", _("Telegram-бот")), ("pos", _("На місці")))
    channel = models.CharField(
        max_length=10, choices=CHANNEL, default=CHANNEL.site, db_index=True, verbose_name="Откуда заказ"
    )
    # как заплатили на точке; у заказов с сайта пусто (там payment_type / payment_status)
    PAYMENT_METHOD = Choices(("cash", _("Готівка")), ("card", _("Картка")), ("iban", _("Переказ на IBAN ФОП")))
    payment_method = models.CharField(
        max_length=10, choices=PAYMENT_METHOD, blank=True, default="", verbose_name="Способ оплаты"
    )
    discount_percent = models.PositiveSmallIntegerField(default=0, verbose_name="Скидка, %")

    class Meta:
        ordering = ["-creation_date"]
        indexes = [
            models.Index(fields=["customer", "-creation_date"], name="order_customer_date_idx"),
            models.Index(fields=["status_order"], name="order_status_idx"),
        ]

    def clean(self):
        if self.payment_type not in dict(self.PAYMENT_CHOICES).keys():
            raise ValidationError({"payment_type": "Выбран неверный способ оплаты."})

    def __str__(self):
        return f"Заказ #{self.pk}"


class OrderItem(models.Model):
    """Позиция заказа: снимок товара и цены на момент оформления."""

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="items")
    product = models.ForeignKey(Product, on_delete=models.SET_NULL, null=True, related_name="+")
    variant = models.ForeignKey(ProductVariant, on_delete=models.PROTECT, related_name="order_items")
    name = models.CharField(max_length=512, verbose_name="Наименование")
    sku = models.CharField(max_length=50, blank=True, default="", verbose_name="Артикул")
    unit_price = models.DecimalField(max_digits=12, decimal_places=2, verbose_name="Цена за единицу")
    quantity = models.DecimalField(max_digits=12, decimal_places=3, verbose_name="Количество")
    # закупка на момент заказа — прибыль в статистике не «плывёт», когда себестоимость товара потом меняется
    unit_cost = models.DecimalField(
        max_digits=14, decimal_places=4, null=True, blank=True, verbose_name="Себестоимость на момент заказа"
    )
    # обычная цена, пока действует «цена для своих» (services.apply_friend_price); пусто — цена обычная
    regular_price = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True, verbose_name="Цена до скидки для своих"
    )
    # своего товара не хватало — продан с остатка поставщика: не резервируется, отгрузка — после оприходования
    on_order = models.BooleanField(default=False, verbose_name="Под заказ у поставщика")
    supplier = models.ForeignKey(
        "warehouse.Supplier", on_delete=models.SET_NULL, null=True, blank=True, related_name="+",
        verbose_name="У кого заказать",
    )

    class Meta:
        verbose_name = "Позиция заказа"
        verbose_name_plural = "Позиции заказа"
        constraints = [
            models.CheckConstraint(condition=models.Q(quantity__gt=0), name="orderitem_quantity_positive"),
        ]

    @property
    def line_total(self):
        return (self.unit_price * self.quantity).quantize(Decimal("0.01"))

    def __str__(self):
        return f"{self.name} × {self.quantity}"


class CustomerNotification(models.Model):
    """
    Письмо покупателю по заказу. Ключ уникален в заказе — одно событие не уходит дважды
    (повтор задачи, повторный ввод той же ТТН, опрос статусов НП каждые 2 часа).
    """

    EVENTS = Choices(
        ("created", "Заказ принят"),
        ("shipped", "Заказ отправлен"),
        ("ttn", "Номер ТТН"),
        ("arrived", "Посылка в отделении"),
        ("paid", "Оплата получена"),
        ("canceled", "Заказ отменён"),
    )
    STATUSES = Choices(("pending", "Отправляется"), ("sent", "Отправлено"), ("failed", "Ошибка"))

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="notifications")
    event = models.CharField(max_length=20, choices=EVENTS)
    key = models.CharField(max_length=80)
    recipient = models.CharField(max_length=254)
    ttn = models.CharField(max_length=20, blank=True, default="")
    status = models.CharField(max_length=10, choices=STATUSES, default=STATUSES.pending)
    error = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    sent_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = "Уведомление покупателю"
        verbose_name_plural = "Уведомления покупателям"
        ordering = ["created_at", "id"]
        constraints = [models.UniqueConstraint(fields=["order", "key"], name="customernotification_order_key_uniq")]

    def __str__(self):
        return f"{self.order} · {self.get_event_display()} · {self.get_status_display()}"
