from django.apps import AppConfig


class ProductsConfig(AppConfig):
    name = "app.apps.products"
    verbose_name = "Каталог"

    def ready(self):
        from . import reviews  # noqa: F401 — оценка товара пересчитывается и вне сайта (админка, скрипты, воркер)
        from .search import register_lookups

        register_lookups()  # field__compact: поиск слитно/раздельно («twbkt» = «TWB KT»)
