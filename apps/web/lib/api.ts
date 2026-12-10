"use client";
let csrf: string | null = null;
export function setCsrf(t: string | null) { csrf = t; }

export class ApiError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined ? "POST" : "GET");
  if (method !== "GET" && !csrf) { const me = await fetch("/api/v1/auth/me", { cache: "no-store" }).then((r) => r.json()); csrf = me.csrfToken ?? null; }
  const r = await fetch(path, { method, cache: "no-store", headers: { ...(opts.body !== undefined ? { "content-type": "application/json" } : {}), ...(csrf ? { "x-csrf-token": csrf } : {}) }, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
  const text = await r.text();
  const data = text ? JSON.parse(text) : {};
  if (!r.ok) {
    if (r.status === 401 && typeof window !== "undefined" && !path.includes("/auth/")) window.location.href = "/entrar";
    throw new ApiError(r.status, data.error ?? "error", data.message ?? "Algo deu errado.");
  }
  return data as T;
}

export const fmtDate = (d: string | Date | null | undefined, withTime = false) => d ? new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "short", year: "numeric", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}) }) : "—";
export const lucky = (n: number) => { const s = String(n).padStart(6, "0"); return `${s.slice(0, 3)}.${s.slice(3)}`; };
export const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const pct = (x: number) => `${(x * 100).toFixed(1).replace(".", ",")}%`;
export const num = (x: number) => x.toLocaleString("pt-BR");
