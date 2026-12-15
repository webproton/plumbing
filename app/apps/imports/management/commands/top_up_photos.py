"""Докачать недостающие фото товаров по ссылкам поставщиков (у товара одно фото, а у поставщика их несколько).

python app/manage.py top_up_photos                     # все поставщики
python app/manage.py top_up_photos --source 3 --limit 50
Можно прервать и запустить снова: товары, где всё уже есть, пропускаются."""

import time

from django.core.management.base import BaseCommand
from django.db.models import Count

from app.apps.imports.models import SupplierItem
from app.apps.imports.photos import MAX_PHOTOS, disk_full, top_up_product_photos
from app.apps.products.models import Product, ProductVariant


class Command(BaseCommand):
    help = "Докачивает недостающие фото товаров по ссылкам поставщиков"

    def add_arguments(self, parser):
        parser.add_argument("--source", type=int, help="только этот источник (id)")
        parser.add_argument("--limit", type=int, default=0, help="не больше стольких товаров")
        parser.add_argument("--pause", type=float, default=0.3, help="пауза между товарами, секунд")

    def handle(self, *args, source, limit, pause, **options):
        items = SupplierItem.objects.filter(variant__isnull=False)
        if source:
            items = items.filter(source_id=source)
        have = {
            pk: extra + bool(photo)
            for pk, photo, extra in Product.objects.annotate(extra=Count("photos")).values_list("pk", "photo", "extra")
        }
        todo: dict[int, tuple[int, list[str]]] = {}  # товар → (вариант, ссылки); у нескольких поставщиков — где больше
        for product_id, variant_id, urls in items.values_list("variant__product_id", "variant_id", "photos"):
            urls = list(dict.fromkeys(urls or []))[:MAX_PHOTOS]
            if len(urls) > max(have.get(product_id, 0), len(todo.get(product_id, (0, []))[1])):
                todo[product_id] = (variant_id, urls)
        self.stdout.write(f"Товаров, где у поставщика фото больше: {len(todo)}")

        saved = products = 0
        for number, (product_id, (variant_id, urls)) in enumerate(todo.items(), 1):
            if limit and number > limit:
                break
            if disk_full():
                self.stderr.write("Мало места на диске — остановлено")
                break
            product = Product.objects.filter(pk=product_id).first()
            if product is None:
                continue
            added = top_up_product_photos(product, urls, ProductVariant.objects.filter(pk=variant_id).first())
            saved += added
            products += bool(added)
            if number % 100 == 0:
                self.stdout.write(f"{number}/{len(todo)}: добавлено {saved} фото")
                self.stdout.flush()
            time.sleep(pause)
        self.stdout.write(f"Готово: {saved} фото у {products} товаров")
