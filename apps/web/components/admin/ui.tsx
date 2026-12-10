"use client";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";

export function useLoad<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    if (!path) return;
    setLoading(true); setError(null);
    try { setData(await api<T>(path)); } catch (e) { setError(e instanceof ApiError ? e.message : "Falha ao carregar."); } finally { setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}

export function PageHead({ title, desc, actions }: { title: string; desc?: string; actions?: React.ReactNode }) {
  return (
    <div className="page-head">
      <div><h1 className="page-title">{title}</h1>{desc && <p className="small mt-1.5 max-w-2xl">{desc}</p>}</div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: "gold" | "volt" | "bad" }) {
  return (
    <div className="stat">
      <div className="small">{label}</div>
      <div className="stat-value tabular" data-tone={tone}>{value}</div>
      {hint && <div className="small mt-1">{hint}</div>}
    </div>
  );
}

export function ErrorBox({ msg, retry }: { msg: string; retry?: () => void }) {
  return <div className="panel panel-pad flex items-center justify-between gap-4" role="alert"><p className="error-text">{msg}</p>{retry && <button className="btn btn-ghost btn-sm" onClick={retry}>Tentar de novo</button>}</div>;
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className="empty"><p className="h3">{title}</p>{children && <div className="small mt-2 max-w-md">{children}</div>}</div>;
}

export function SkeletonRows({ rows = 6 }: { rows?: number }) {
  return <div className="grid gap-2 p-4" aria-busy="true" aria-label="Carregando">{Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton" style={{ height: 18, width: `${90 - (i % 3) * 15}%` }} />)}</div>;
}

/** Barras simples em SVG (sem biblioteca). */
export function Bars({ data, height = 140, label }: { data: { x: string; y: number }[]; height?: number; label: string }) {
  if (!data.length) return <Empty title="Sem dados no período" />;
  const max = Math.max(...data.map((d) => d.y), 1);
  const bw = 100 / data.length;
  return (
    <figure className="m-0">
      <svg viewBox={`0 0 100 ${height / 4}`} preserveAspectRatio="none" width="100%" height={height} role="img" aria-label={label}>
        {data.map((d, i) => { const h = (d.y / max) * (height / 4 - 2); return <rect key={d.x} x={i * bw + bw * 0.15} y={height / 4 - h} width={bw * 0.7} height={h} rx="0.6" fill="var(--volt)" opacity={i === data.length - 1 ? 1 : 0.55}><title>{`${d.x}: ${d.y.toLocaleString("pt-BR")}`}</title></rect>; })}
      </svg>
      <figcaption className="mt-2 flex justify-between small"><span>{data[0]?.x}</span><span>{data[data.length - 1]?.x}</span></figcaption>
    </figure>
  );
}

export function Toast({ msg, tone = "ok", onDone }: { msg: string | null; tone?: "ok" | "bad"; onDone: () => void }) {
  useEffect(() => { if (msg) { const t = setTimeout(onDone, 4200); return () => clearTimeout(t); } }, [msg, onDone]);
  if (!msg) return null;
  return <div className="toast" data-tone={tone} role="status" aria-live="polite">{msg}</div>;
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "bad" } | null>(null);
  const run = async <T,>(fn: () => Promise<T>, ok?: string | ((r: T) => string)) => {
    setBusy(true);
    try { const r = await fn(); if (ok) setToast({ msg: typeof ok === "function" ? ok(r) : ok, tone: "ok" }); return r; }
    catch (e) { setToast({ msg: e instanceof ApiError ? e.message : "Algo deu errado.", tone: "bad" }); return undefined; }
    finally { setBusy(false); }
  };
  const node = <Toast msg={toast?.msg ?? null} tone={toast?.tone} onDone={() => setToast(null)} />;
  return { busy, run, node };
}

const STATES: Record<string, [string, string]> = { DRAFT: ["Rascunho", ""], SANDBOX_TESTING: ["Em teste", "volt"], SCHEDULED: ["Agendada", "warn"], ACTIVE: ["Ativa", "ok"], PAUSED: ["Pausada", "warn"], CLOSED: ["Encerrada", ""], SNAPSHOT_LOCKED: ["Snapshot congelado", "gold"], DRAWN: ["Apurada", "gold"], ARCHIVED: ["Arquivada", ""] };
export function StateBadge({ s }: { s: string }) { const [l, t] = STATES[s] ?? [s, ""]; return <span className="status" data-tone={t}>{l}</span>; }
export const stateLabel = (s: string) => STATES[s]?.[0] ?? s;
