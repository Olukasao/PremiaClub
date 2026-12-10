import type { Pool } from "mysql2/promise";
import { TZ } from "@premiaclub/shared";

/** Data local (AAAA-MM-DD) em America/Sao_Paulo de um instante. */
export function localDate(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
export function addDays(iso: string, n: number): string {
  const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}
export function monthKey(iso: string) { return iso.slice(0, 7); }

/**
 * Relógio VIRTUAL: usado só pela lógica de simulação do Lab (gerar faturas/eventos, decidir expiração de
 * pedidos fictícios). NUNCA usado por sessões, TOTP, assinatura HMAC ou rate limit — esses usam Date.now().
 */
export async function virtualNow(db: Pool): Promise<Date> {
  const [r] = await db.query<any[]>("SELECT value FROM system_settings WHERE setting_key='lab.virtual_clock_offset_ms'");
  const off = Number(typeof r[0]?.value === "string" ? JSON.parse(r[0].value) : r[0]?.value ?? 0);
  return new Date(Date.now() + (Number.isFinite(off) ? off : 0));
}
