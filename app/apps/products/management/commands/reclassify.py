from collections import Counter

from django.core.management.base import BaseCommand

from app.apps.products.catalog.services import ensure_taxonomy
from app.apps.products.catalog.taxonomy import HEAD, VERTICALS, lead
from app.apps.products.models import Category, Product


class Command(BaseCommand):
    help = (
        "Переложить товары по началу названия («Ванна одноваж.» → змішувачі). Трогает только направления с правилами "
        "HEAD. Без --apply — только показать, сколько и куда."
    )

    def add_arguments(self, parser):
        parser.add_argument("--apply", action="store_true")

    def handle(self, *args, **options):
        moves: dict[tuple[str, str], list[int]] = {}
        for key, rules in HEAD.items():
            rows = Product.objects.filter(category__vertical=key).values_list("id", "name", "category__slug")
            for pk, name, slug in rows:
                start = lead(name or "")
                target = next((to for rx, to in rules if rx.search(start)), None)
                if target and target != slug:
                    moves.setdefault((slug, target), []).append(pk)
        for (old, new), ids in sorted(moves.items(), key=lambda item: -len(item[1])):
            self.stdout.write(f"{old} → {new}: {len(ids)}")
        total = sum(map(len, moves.values()))
        if options["apply"] and total:
            for key in HEAD:
                ensure_taxonomy(VERTICALS[key])
            by_slug = dict(Category.objects.values_list("slug", "pk"))
            targets = Counter()
            for (_old, new), ids in moves.items():
                targets[new] += Product.objects.filter(pk__in=ids).update(category_id=by_slug[new])
            total = sum(targets.values())
        self.stdout.write(self.style.SUCCESS(f"{'Перенесено' if options['apply'] else 'Будет перенесено'}: {total}"))
