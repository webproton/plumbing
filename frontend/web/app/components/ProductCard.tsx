import { ImageOff } from "lucide-react";
import { Link, useT } from "~/i18n/react";

import { availabilityOf } from "~/lib/availability";
import type { ProductListItem } from "~/lib/types";
import { thumb } from "~/lib/thumb";

import { AddToCartButton } from "./AddToCartButton";
import { CompareButton } from "./CompareButton";
import { Price } from "./Price";
import { Stars } from "./Stars";
import { Badge } from "./ui";

export function ProductCard({ product }: { product: ProductListItem }) {
  const t = useT();
  const variant = product.first_variant;
  const image = variant?.photo ?? product.photo;
  const availability = availabilityOf(variant);
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-line bg-white transition-shadow hover:shadow-lg">
      <Link to={`/product/${product.slug}`} prefetch="intent" className="relative block aspect-square bg-surface">
        {image ? (
          <img
            src={thumb(image, 400)}
            alt={product.name}
            loading="lazy"
            className="size-full object-contain p-4 transition-transform group-hover:scale-105"
          />
        ) : (
          <ImageOff className="absolute inset-0 m-auto size-10 text-muted" aria-hidden />
        )}
        {variant && variant.discount > 0 && (
          <span className="absolute top-3 left-3 rounded-full bg-danger px-2 py-0.5 text-xs font-semibold text-white">
            −{variant.discount}%
          </span>
        )}
      </Link>
      <CompareButton slug={product.slug} icon />
      <div className="flex flex-1 flex-col gap-3 p-4">
        {product.category && <span className="text-xs text-muted">{product.category}</span>}
        <Link to={`/product/${product.slug}`} prefetch="intent" className="line-clamp-2 font-medium hover:text-brand-600">
          {product.name}
        </Link>
        {Boolean(product.reviews_count) && (
          <Link to={`/product/${product.slug}#reviews`} className="flex items-center gap-1.5 text-sm text-muted">
            <Stars value={Number(product.rating)} /> {product.reviews_count}
          </Link>
        )}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
          <Price value={product.price} original={variant?.original_price} />
          <Badge tone={availability === "out" ? "muted" : "success"}>
            {availability === "out" ? t("product.outOfStock") : t("product.inStock")}
          </Badge>
        </div>
        {variant && (
          <AddToCartButton
            productId={product.id}
            variantId={variant.id}
            disabled={availability === "out"}
            size="sm"
            track={{ id: variant.id, name: product.name, price: Number(variant.price ?? product.price ?? 0) }}
          />
        )}
      </div>
    </article>
  );
}
