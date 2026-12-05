from django.utils.translation import gettext as _
from django_ratelimit.decorators import ratelimit
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from app.core import telegram

from .models import SiteSettings
from .serializers import CallbackSerializer, ShopSettingsSerializer, SiteSettingsSerializer


@api_view(["POST"])
@permission_classes([AllowAny])
@ratelimit(key="ip", rate="10/m", block=True)
def callback_request(request):
    """Заявка «перезвоните мне» → сообщение менеджеру в Telegram."""
    serializer = CallbackSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data

    chat_id = telegram.next_manager_chat_id()
    if not chat_id:
        return Response({"detail": _("Сервис временно недоступен")}, status=status.HTTP_503_SERVICE_UNAVAILABLE)

    e = telegram.esc
    text = (
        "📞 <b>Новая заявка на звонок</b>\n\n"
        f"Телефон: {e(data['phone'])}\n"
        f"Email: {e(data.get('email'))}\n"
        f"Telegram: {e(data.get('telegram'))}"
    )
    if data.get("comment"):
        text += f"\n\n{e(data['comment'])}"
    if not telegram.send_message(chat_id, text):
        return Response(
            {"detail": _("Не удалось отправить заявку, попробуйте позже")}, status=status.HTTP_503_SERVICE_UNAVAILABLE
        )
    return Response({"status": "ok"}, status=status.HTTP_201_CREATED)


class SiteSettingsView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        settings_obj = SiteSettings.objects.first()
        if not settings_obj:
            return Response({"detail": "settings not found"}, status=status.HTTP_404_NOT_FOUND)
        return Response(SiteSettingsSerializer(settings_obj).data)


class IsShopAdmin(BasePermission):
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.is_superuser)


class ShopSettingsView(APIView):
    """GET/PATCH настроек магазина (только администратор)."""

    permission_classes = [IsShopAdmin]

    def get(self, request):
        from django.conf import settings

        from app.apps.delivery import novaposhta

        shop = SiteSettings.current()
        data = ShopSettingsSerializer(shop).data
        base = settings.FRONTEND_URL.rstrip("/")
        feeds = (
            {name: f"{base}/api/feeds/{shop.feeds_token}/{name}" for name in ("prom.yml", "rozetka.yml", "google.xml")}
            if shop.feeds_enabled and shop.feeds_token
            else {}
        )
        return Response(
            {
                **data,
                "np_key_configured": novaposhta.enabled_ttn(),
                "telegram_bot_configured": bool(settings.TELEGRAM_BOT_TOKEN),
                "feed_urls": feeds,
            }
        )

    def patch(self, request):
        shop = SiteSettings.current()
        serializer = ShopSettingsSerializer(shop, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        if not shop.phone and not serializer.validated_data.get("phone"):
            serializer.validated_data["phone"] = ""
        shop = serializer.save()
        if shop.feeds_enabled:
            from app.apps.marketing.services import ensure_feeds_token

            # новый токен — старые ссылки на фиды перестают работать
            ensure_feeds_token(
                shop, regenerate=str(request.data.get("regenerate_feeds_token")).lower() in ("1", "true")
            )
        return self.get(request)
