import { data } from "react-router";

import { LOCALE, makeT, type Lang } from "~/i18n";

import { config } from "./config.server";
import type { AppSession } from "./session.server";
import type { FieldErrors } from "./types";

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: unknown,
    public lang: Lang = "uk",
  ) {
    super(`API ${status}`);
  }

  /** Ошибки DRF → {поле: "сообщение"}; общие ошибки — в ключе "form" */
  get fieldErrors(): FieldErrors {
    return toFieldErrors(this.body, makeT(this.lang)("error.generic"));
  }

  get code(): string | undefined {
    return isRecord(this.body) && typeof this.body.code === "string" ? this.body.code : undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Все тексты из ошибки DRF любой вложенности: ["…"], {"0": {"variant": ["…"]}}, [{…}] */
function messagesOf(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.flatMap(messagesOf);
  if (isRecord(value)) return Object.values(value).flatMap(messagesOf);
  return [String(value)];
}

export function toFieldErrors(body: unknown, fallback = "Не вдалося виконати запит. Спробуйте ще раз."): FieldErrors {
  if (typeof body === "string") return { form: body };
  if (Array.isArray(body)) return { form: body.map(String).join(" ") };
  if (!isRecord(body)) return { form: fallback };
  const errors: FieldErrors = {};
  for (const [key, value] of Object.entries(body)) {
    if (key === "code") continue;
    const message = messagesOf(value).join(" ");
    const field = key === "detail" || key === "non_field_errors" ? "form" : key;
    errors[field] = errors[field] ? `${errors[field]} ${message}` : message;
  }
  return Object.keys(errors).length ? errors : { form: fallback };
}

/**
 * Часть фото (дополнительные фото товара, категории) Django отдаёт полным адресом — с тем хостом, куда пришёл запрос.
 * Витрина ходит к нему по внутренней сети (http://app:8000), и в браузере такие фото не открываются — оставляем /media/….
 */
export function publicMedia(text: string): string {
  return text.replaceAll(`${config.apiUrl}/media/`, "/media/");
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

interface RequestOptions {
  query?: Record<string, string | number | undefined | null>;
  body?: unknown;
  auth?: boolean; // прикладывать токен пользователя (по умолчанию — если он есть)
  timeoutMs?: number; // по умолчанию 15 с; длинные операции (импорт, публикация) — до LONG_TIMEOUT
}

/** Для тяжёлых запросов (разбор файла импорта, создание сотен товаров). Меньше proxy_read_timeout nginx. */
export const LONG_TIMEOUT = 90_000;

/** Сколько держим ответы, одинаковые для всех покупателей (меню, телефон, акции): правка в кабинете видна через минуту. */
const SHARED_TTL = 60_000;
/** Сервер не ответил — показываем прежний ответ и пробуем снова через столько */
const SHARED_RETRY = 10_000;
/** Ключ зависит от ?store= и домена из запроса — ограничиваем, чтобы чужими адресами не забили память */
const SHARED_MAX = 200;

const sharedAnswers = new Map<string, { until: number; value: Promise<unknown> }>();

export function clearShared() {
  sharedAnswers.clear();
}

/**
 * Клиент Django API для loaders/actions. Создаётся на каждый запрос (см. root middleware).
 * Если access-токен истёк, один раз обновляет его по refresh и сохраняет в сессию.
 */
export class Api {
  constructor(
    private session: AppSession,
    private clientIp: string | null,
    private lang: Lang = "uk",
    /** витрина клиента: slug из ?store= и домен, на который зашёл покупатель */
    private storefront: { slug: string | null; host: string | null } = { slug: null, host: null },
  ) {}

  get isAuthenticated(): boolean {
    return this.session.has("access");
  }

  get<T>(path: string, opts: RequestOptions = {}) {
    return this.request<T>("GET", path, opts);
  }
  /**
   * GET для того, что одинаково у всех (шапка и подвал). Запрашивается без входа и раз в минуту на витрину и язык:
   * иначе каждая страница тратила 5 запросов из лимита покупателя, и каталог «ломался» после ~20 страниц за минуту.
   */
  shared<T>(path: string, query?: RequestOptions["query"]): Promise<T> {
    const key = JSON.stringify([path, query ?? null, this.lang, this.storefront.slug, this.storefront.host]);
    const old = sharedAnswers.get(key);
    if (old && old.until > Date.now()) return old.value as Promise<T>;
    const entry = { until: Date.now() + SHARED_TTL, value: undefined as unknown as Promise<unknown> };
    entry.value = this.request<T>("GET", path, { query, auth: false }).catch((e: unknown) => {
      if (!old) {
        if (sharedAnswers.get(key) === entry) sharedAnswers.delete(key);
        throw e;
      }
      entry.until = Date.now() + SHARED_RETRY;
      return old.value;
    });
    sharedAnswers.delete(key); // обновлённый — в конец очереди на вытеснение
    sharedAnswers.set(key, entry);
    if (sharedAnswers.size > SHARED_MAX) sharedAnswers.delete(sharedAnswers.keys().next().value!);
    return entry.value as Promise<T>;
  }
  post<T>(path: string, body?: unknown, opts: RequestOptions = {}) {
    return this.request<T>("POST", path, { ...opts, body });
  }
  put<T>(path: string, body?: unknown, opts: RequestOptions = {}) {
    return this.request<T>("PUT", path, { ...opts, body });
  }
  patch<T>(path: string, body?: unknown, opts: RequestOptions = {}) {
    return this.request<T>("PATCH", path, { ...opts, body });
  }
  delete<T>(path: string, opts: RequestOptions = {}) {
    return this.request<T>("DELETE", path, opts);
  }

  async request<T>(method: Method, path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
    const url = new URL(`${config.apiUrl}/api${path}`);
    for (const [k, v] of Object.entries(opts.query ?? {})) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
    }
    // язык ответов API (тексты ошибок валидации)
    const headers: Record<string, string> = { Accept: "application/json", "Accept-Language": LOCALE[this.lang] };
    const isForm = opts.body instanceof FormData;
    // FormData: браузер/fetch сами выставят multipart с boundary
    if (opts.body !== undefined && !isForm) headers["Content-Type"] = "application/json";
    if (this.clientIp) headers["X-Real-IP"] = this.clientIp;
    if (this.storefront.slug) headers["X-Storefront"] = this.storefront.slug;
    if (this.storefront.host) headers["X-Storefront-Host"] = this.storefront.host;
    const token = this.session.get("access");
    if (token && opts.auth !== false) headers.Authorization = `Bearer ${token}`;

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers,
        body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
      });
    } catch {
      throw new ApiError(503, { detail: makeT(this.lang)("error.unavailable") }, this.lang);
    }

    if (response.status === 401 && token && opts.auth !== false && !retried) {
      // истёк access: обновляем; если сессия мертва — повторяем как гость (публичные страницы не ломаются)
      const refreshed = await this.refresh();
      return this.request<T>(method, path, refreshed ? opts : { ...opts, auth: false }, true);
    }
    if (response.status === 204) return undefined as T;

    const text = publicMedia(await response.text());
    let body: unknown = text;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      /* не JSON (например, HTML-страница ошибки) — оставляем текст */
    }
    if (response.status === 429 && method === "GET") {
      // страница открывается слишком часто: отдаём 429 (не 500) и через сколько секунд повторить — см. ErrorBoundary
      throw data({ retryAfter: Number(response.headers.get("Retry-After")) || 10 }, { status: 429 });
    }
    if (!response.ok) throw new ApiError(response.status, body, this.lang);
    return body as T;
  }

  private async refresh(): Promise<boolean> {
    const refresh = this.session.get("refresh");
    if (!refresh) return false;
    try {
      const response = await fetch(`${config.apiUrl}/api/dj-rest-auth/token/refresh/`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ refresh }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        this.signOut();
        return false;
      }
      const data = (await response.json()) as { access: string; refresh?: string };
      this.session.set("access", data.access);
      if (data.refresh) this.session.set("refresh", data.refresh);
      return true;
    } catch {
      return false;
    }
  }

  /** Сырой ответ API (скачивание файлов). Токен подставляется на сервере витрины. */
  async download(path: string, retried = false, timeoutMs = 30_000): Promise<Response> {
    const token = this.session.get("access");
    const response = await fetch(`${config.apiUrl}/api${path}`, {
      headers: { "Accept-Language": LOCALE[this.lang], ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 401 && token && !retried && (await this.refresh())) return this.download(path, true, timeoutMs);
    if (!response.ok) {
      // ресурсные маршруты (PDF, файлы): отдаём статус и текст ошибки бэкенда, а не 500
      const body: unknown = await response.json().catch(() => null);
      const message = messagesOf(body).join(" ") || makeT(this.lang)("error.generic");
      throw new Response(message, { status: response.status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    return response;
  }

  signIn(tokens: { access: string; refresh: string }, user: { email: string; name: string; staff?: boolean }) {
    this.session.set("access", tokens.access);
    this.session.set("refresh", tokens.refresh);
    this.session.set("user", user);
  }

  signOut() {
    this.session.unset("access");
    this.session.unset("refresh");
    this.session.unset("user");
  }
}
