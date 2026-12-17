import { afterEach, describe, expect, it, vi } from "vitest";

import { Api, ApiError, clearShared, toFieldErrors } from "~/lib/api.server";
import { getCart } from "~/lib/cart.server";
import { config } from "~/lib/config.server";
import { sessionStorage } from "~/lib/session.server";

function json(status: number, body: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function makeApi(data: Record<string, unknown> = {}) {
  const session = await sessionStorage.getSession();
  for (const [k, v] of Object.entries(data)) session.set(k as never, v as never);
  return { session, api: new Api(session, "203.0.113.7") };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  clearShared();
});

describe("toFieldErrors", () => {
  it("flattens DRF errors", () => {
    expect(toFieldErrors({ email: ["Обязательное поле."], non_field_errors: ["Неверный пароль"] })).toEqual({
      email: "Обязательное поле.",
      form: "Неверный пароль",
    });
    expect(toFieldErrors({ detail: "Нет доступа", code: "x" })).toEqual({ form: "Нет доступа" });
  });
});

describe("Api", () => {
  it("sends bearer token and client IP", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { ok: 1 }));
    vi.stubGlobal("fetch", fetchMock);
    const { api } = await makeApi({ access: "A1" });
    await api.get("/products/", { query: { page: 2, empty: "" } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/products\/\?page=2$/);
    expect(init.headers.Authorization).toBe("Bearer A1");
    expect(init.headers["X-Real-IP"]).toBe("203.0.113.7");
  });

  it("фото с внутренним адресом сервера отдаёт как /media/… — иначе в браузере не открываются", async () => {
    const body = {
      photo: "/media/products/a-1.jpg",
      photos: [{ photo: `${config.apiUrl}/media/products_new/a-2.jpg` }, { photo: "https://cdn.supplier.ua/media/a-3.jpg" }],
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(200, body)));
    const { api } = await makeApi();
    await expect(api.get("/products/a/")).resolves.toEqual({
      photo: "/media/products/a-1.jpg",
      photos: [{ photo: "/media/products_new/a-2.jpg" }, { photo: "https://cdn.supplier.ua/media/a-3.jpg" }],
    });
  });

  it("refreshes expired access token once and stores the new one", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(401, { detail: "expired" }))
      .mockResolvedValueOnce(json(200, { access: "A2", refresh: "R2" }))
      .mockResolvedValueOnce(json(200, { ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const { api, session } = await makeApi({ access: "A1", refresh: "R1" });
    await expect(api.get("/dj-rest-auth/profile/")).resolves.toEqual({ ok: true });
    expect(session.get("access")).toBe("A2");
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe("Bearer A2");
  });

  it("falls back to guest when the session is dead", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(401, {}))
      .mockResolvedValueOnce(json(401, { detail: "refresh expired" }))
      .mockResolvedValueOnce(json(200, []));
    vi.stubGlobal("fetch", fetchMock);
    const { api, session } = await makeApi({ access: "A1", refresh: "R1", user: { email: "a@b.c", name: "" } });
    await expect(api.get("/category/")).resolves.toEqual([]);
    expect(session.has("user")).toBe(false);
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBeUndefined();
  });

  it("throws ApiError with body on failure and 503 when unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(400, { detail: "x", code: "insufficient_stock" })));
    const { api } = await makeApi();
    const err = (await api.post("/orders/order-create/", {}).catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("insufficient_stock");

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("ECONNREFUSED")));
    expect(((await api.get("/x/").catch((e: unknown) => e)) as ApiError).status).toBe(503);
  });

  it("download: ошибка бэкенда — Response с его статусом и текстом, а не 500", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json(400, { detail: "Вкажіть товари" })));
    const { api } = await makeApi({ access: "A1" });
    const err = (await api.download("/warehouse/labels/").catch((e: unknown) => e)) as Response;
    expect(err).toBeInstanceOf(Response);
    expect(err.status).toBe(400);
    expect(await err.text()).toBe("Вкажіть товари");
  });
});

describe("toFieldErrors — вложенные ошибки DRF", () => {
  it("собирает текст из словаря по индексам и списков объектов", () => {
    expect(toFieldErrors({ cart_items: { "0": { variant: ["Товар не знайдено"] } } })).toEqual({ cart_items: "Товар не знайдено" });
    expect(toFieldErrors({ cart_items: [{ quantity: ["Забагато"] }, {}] })).toEqual({ cart_items: "Забагато" });
    expect(toFieldErrors({ detail: "Помилка" })).toEqual({ form: "Помилка" });
  });
});

describe("меньше запросов на страницу (лимит API — на адрес покупателя)", () => {
  it("shared: одинаковое для всех запрашивается раз в минуту и без входа", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockImplementation(async () => json(200, [1]));
    vi.stubGlobal("fetch", fetchMock);
    const first = await makeApi({ access: "A1" });
    const second = await makeApi();
    await Promise.all([first.api.shared("/promos/"), second.api.shared("/promos/")]);
    await second.api.shared("/promos/");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
    vi.advanceTimersByTime(61_000);
    await second.api.shared("/promos/");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("shared: у витрины и языка — свой ответ", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => json(200, []));
    vi.stubGlobal("fetch", fetchMock);
    const { session } = await makeApi();
    await new Api(session, null, "uk", { slug: null, host: "a.ua" }).shared("/promos/");
    await new Api(session, null, "ru", { slug: null, host: "a.ua" }).shared("/promos/");
    await new Api(session, null, "uk", { slug: "bpump", host: "a.ua" }).shared("/promos/");
    await new Api(session, null, "uk", { slug: null, host: "b.ua" }).shared("/promos/");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("shared: отказ сервера — прежний ответ, а без прежнего ошибка не запоминается", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(500, {}))
      .mockResolvedValueOnce(json(200, ["меню"]))
      .mockResolvedValueOnce(json(429, {}));
    vi.stubGlobal("fetch", fetchMock);
    const { api } = await makeApi();
    await expect(api.shared("/category/")).rejects.toBeInstanceOf(ApiError);
    await expect(api.shared("/category/")).resolves.toEqual(["меню"]);
    vi.advanceTimersByTime(61_000);
    await expect(api.shared("/category/")).resolves.toEqual(["меню"]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("корзину гостя без cart_uuid не запрашиваем", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const guest = await makeApi();
    await expect(getCart(guest.api, guest.session)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    const buyer = await makeApi({ access: "A1" });
    await getCart(buyer.api, buyer.session);
    const returning = await makeApi({ cartUuid: "u1" });
    await getCart(returning.api, returning.session);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("429 при открытии страницы — ответ 429 с паузой, а не «щось пішло не так»", async () => {
    const refused = new Response("{}", { status: 429, headers: { "Retry-After": "17" } });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(refused));
    const { api } = await makeApi();
    const err = (await api.get("/products/").catch((e: unknown) => e)) as { data: unknown; init: { status: number } };
    expect(err.init.status).toBe(429);
    expect(err.data).toEqual({ retryAfter: 17 });
  });
});
