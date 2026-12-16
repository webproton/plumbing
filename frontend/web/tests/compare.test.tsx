import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub, useLoaderData } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CompareButton } from "~/components/CompareButton";
import { formatRating, Stars } from "~/components/Stars";
import { cleanSlugs, compareHref, compareRows, setCompare, toggleCompare } from "~/lib/compare";
import type { ProductDetail } from "~/lib/types";
import Compare from "~/routes/compare";

const product = (slug: string, brand: string | null, attributes: Record<string, string>) =>
  ({ slug, variants: [{ brand: brand ? { id: 1, name: brand } : null, attributes }] }) as unknown as ProductDetail;

const renderInRouter = (ui: React.ReactNode) => {
  const Stub = createRoutesStub([{ id: "root", path: "/", loader: () => ({ lang: "uk" }), Component: () => ui }]);
  return render(<Stub />);
};

beforeEach(() => {
  localStorage.clear();
  window.dispatchEvent(new Event("compare-change"));
});

describe("compare list", () => {
  it("keeps only valid unique slugs, four at most", () => {
    expect(cleanSlugs(["a", "a", "", 5, "../x", "b", "c", "d", "e"])).toEqual(["a", "b", "c", "d"]);
    expect(cleanSlugs("a")).toEqual([]);
    expect(compareHref(["a", "b"])).toBe("/compare?p=a,b");
  });

  it("toggles and refuses the fifth", () => {
    expect(["a", "b", "c", "d"].map(toggleCompare)).toEqual([true, true, true, true]);
    expect(toggleCompare("e")).toBe(false);
    expect(toggleCompare("a")).toBe(true);
    expect(JSON.parse(localStorage.getItem("compare")!)).toEqual(["b", "c", "d"]);
  });

  it("survives broken storage", () => {
    localStorage.setItem("compare", "{oops");
    expect(toggleCompare("a")).toBe(true);
  });

  it("button shows state and tells when the list is full", async () => {
    renderInRouter(<CompareButton slug="gen" />);
    const button = await screen.findByRole("button", { name: "Порівняти" });
    await userEvent.click(button);
    expect(screen.getByRole("button", { name: "У порівнянні" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "У порівнянні" }));
    setCompare(["a", "b", "c", "d"]);
    await userEvent.click(await screen.findByRole("button", { name: "Порівняти" }));
    expect(screen.getByRole("status")).toHaveTextContent("Порівнюємо до 4 товарів");
  });
});

describe("compareRows", () => {
  it("brand first, then common specs; marks the same values", () => {
    const rows = compareRows(
      [
        product("a", "Vitals", { Вага: "10 кг", Потужність: "5 кВт", Колір: "синій" }),
        product("b", "KOER", { Потужність: "5 КВТ", Вага: "12 кг" }),
      ],
      { brand: "Бренд" },
    );
    expect(rows.map((r) => r.name)).toEqual(["Бренд", "Вага", "Потужність", "Колір"]);
    expect(rows.map((r) => r.same)).toEqual([false, false, true, false]);
    expect(rows[3].values).toEqual(["синій", ""]);
  });
});

describe("Stars", () => {
  it("rounds to one digit and reads aloud", async () => {
    expect(formatRating(4.33)).toBe("4,3");
    expect(formatRating(5)).toBe("5");
    renderInRouter(<Stars value={4.33} />);
    expect(await screen.findByRole("img", { name: "Оцінка 4,3 з 5" })).toBeInTheDocument();
  });
});

describe("/compare without a list", () => {
  it("opens the saved list with a single request", async () => {
    localStorage.setItem("compare", '["a","b"]');
    const loader = vi.fn(async ({ request }: { request: Request }) => {
      await new Promise((r) => setTimeout(r, 20));
      const slugs = (new URL(request.url).searchParams.get("p") ?? "").split(",").filter(Boolean);
      return {
        products: slugs.map((slug, i) => ({ id: i + 1, slug, name: `Товар ${slug}`, photo: null, variants: [] })),
      };
    });
    const Page = Compare as unknown as React.ComponentType<{ loaderData: unknown }>;
    const Stub = createRoutesStub([
      { id: "root", path: "/compare", loader, Component: () => <Page loaderData={useLoaderData()} /> },
    ]);
    render(<Stub initialEntries={["/compare"]} hydrationData={{ loaderData: { root: { products: [], lang: "uk" } } }} />);
    expect(await screen.findByText("Товар a")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 100));
    expect(loader).toHaveBeenCalledTimes(1);
  });
});
