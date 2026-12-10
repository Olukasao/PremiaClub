"use client";
import { useEffect, useState } from "react";
/** Tipos e rótulos do site público (dados de /api/v1/public/*). */
export type PublicCampaign = {
  id: string; slug: string; title: string; summary: string; description: string | null; kind: string; state: string;
  visualTheme: string; heroImage: string | null; startsAt: string; endsAt: string; drawAt: string;
  ticketsIssued: number; winnersCount: number; partner: string; sandbox: true;
  mainPrize: { name: string; image: string | null; referenceValueCents: number | null } | null;
};
export type PublicDraw = {
  executedAt: string; algorithm: string; algorithmDescription: string;
  snapshot: { sha256: string; entries: number }; reportSha256: string;
  results: { position: number; luckyNumber: number; winnerAlias: string; city: string; prize: string }[];
};
export type PublicDrawRow = { campaign: PublicCampaign; snapshot: { sha256: string; entries: number } | null; draw: PublicDraw | null };
export type PublicWinner = PublicDraw["results"][number] & { campaignId: string; campaign: string; partner: string; executedAt: string };
export type PublicStats = { openCampaigns: number; drawnCampaigns: number; winners: number; partners: number };

export const KIND: Record<string, string> = { FREE_PROMO: "Gratuita", LOYALTY: "Fidelidade", PARTNER_EXCLUSIVE: "Exclusiva de parceiro", COLLECTIVE: "Coletiva", INSTITUTIONAL: "Institucional", SEASONAL: "Sazonal", SANDBOX_EXPERIMENT: "Experimento" };
export const STATE: Record<string, [string, string]> = { ACTIVE: ["Participações abertas", "ok"], SCHEDULED: ["Agendada", "warn"], PAUSED: ["Pausada", "warn"], CLOSED: ["Encerrada", ""], SNAPSHOT_LOCKED: ["Apuração em preparo", "gold"], DRAWN: ["Apurada", "gold"] };

export async function pub<T>(path: string): Promise<T> {
  const r = await fetch(`/api/v1/public/${path}`, { cache: "no-store" });
  if (!r.ok) { await r.text().catch(() => ""); throw new Error(r.status === 404 ? "Não encontrado." : "Não foi possível carregar agora."); }
  return r.json() as Promise<T>;
}
/** Carrega um endpoint público; data=null enquanto carrega. */
export function usePublic<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { let on = true; pub<T>(path).then((d) => on && setData(d)).catch((e) => on && setError(e.message)); return () => { on = false; }; }, [path]);
  return { data, error };
}

/** Login só existe no computador do PremiaClub (127.0.0.1). Na rede do escritório, o site é só para ver. */
export function useCanSignIn() {
  const [ok, setOk] = useState(false);
  useEffect(() => setOk(["127.0.0.1", "localhost"].includes(window.location.hostname)), []);
  return ok;
}
