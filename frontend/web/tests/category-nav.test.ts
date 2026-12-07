import { describe, expect, it } from "vitest";

import { categoryTree, openPath } from "~/lib/categories";
import type { Category } from "~/lib/types";

const c = (slug: string, depth: number) => ({ id: 1, slug, name: slug, photo: null, product_list: "", depth }) as Category;
const list = [c("water", 0), c("water-inshe", 1), c("bath", 1), c("taps", 2), c("power", 0)];

describe("дерево категорий каталога", () => {
  it("собирает вложенность из depth, «інше» — в конце", () => {
    const tree = categoryTree(list);
    expect(tree.map((n) => n.slug)).toEqual(["water", "power"]);
    expect(tree[0]!.children.map((n) => n.slug)).toEqual(["bath", "water-inshe"]);
    expect(tree[0]!.children[0]!.children.map((n) => n.slug)).toEqual(["taps"]);
  });

  it("раскрыта только ветка выбранной категории", () => {
    expect(openPath(list, "taps")).toEqual(["water", "bath", "taps"]);
    expect(openPath(list, "")).toEqual([]);
    expect(openPath(list, "nema")).toEqual([]);
  });
});
