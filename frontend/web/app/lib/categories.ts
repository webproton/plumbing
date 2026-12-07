import type { SearchOption } from "~/components/SearchSelect";

import type { Category } from "./types";

/** Категории для поиска-выбора: с отступом по дереву и числом товаров, если оно известно */
export function categoryOptions(categories: Category[], counts?: Map<number, number>): SearchOption[] {
  return categories
    .filter((c) => !counts || counts.has(c.id))
    .map((c) => ({
      value: String(c.id),
      label: c.name,
      indent: c.depth ?? 0,
      hint: counts?.has(c.id) ? String(counts.get(c.id)) : undefined,
    }));
}

export interface CategoryNode extends Category {
  children: CategoryNode[];
}

/** Плоский список по порядку дерева (с depth) → вложенное дерево; «інше» — последним на своём уровне */
export function categoryTree(categories: Category[]): CategoryNode[] {
  const roots: CategoryNode[] = [];
  const path: CategoryNode[] = [];
  for (const category of categories) {
    const depth = Math.min(category.depth ?? 0, path.length);
    const node: CategoryNode = { ...category, children: [] };
    path.length = depth;
    (path[depth - 1]?.children ?? roots).push(node);
    path.push(node);
  }
  const otherLast = (nodes: CategoryNode[]) => {
    nodes.sort((a, b) => Number(a.slug.endsWith("-inshe")) - Number(b.slug.endsWith("-inshe")));
    nodes.forEach((n) => otherLast(n.children));
  };
  otherLast(roots);
  return roots;
}

/** Выбранная категория и все её родители — эту ветку показываем раскрытой */
export function openPath(categories: Category[], slug: string): string[] {
  const walk = (nodes: CategoryNode[]): string[] => {
    for (const node of nodes) {
      if (node.slug === slug) return [node.slug];
      const below = walk(node.children);
      if (below.length) return [node.slug, ...below];
    }
    return [];
  };
  return slug ? walk(categoryTree(categories)) : [];
}
