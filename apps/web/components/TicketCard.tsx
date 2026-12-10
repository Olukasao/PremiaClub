"use client";
import { useState } from "react";
import { lucky, fmtDate } from "@/lib/api";

export type TicketView = { id: string; luckyNumber: number; campaign: string; partner: string; origin: string; status: string; issuedAt: string; verificationCode: string; theme?: string };

const ORIGIN: Record<string, string> = { partner_payment: "Fatura paga em dia", sandbox_order: "Compra fictícia (Lab)", manual_grant: "Concessão de teste" };
export const originLabel = (s: string) => ORIGIN[s] ?? s;

/** Bilhete colecionável: frente/verso com virada 3D em CSS (resposta a clique, não decoração). */
export function TicketCard({ t, revealed = true, onOpen }: { t: TicketView; revealed?: boolean; onOpen?: () => void }) {
  const [flipped, setFlipped] = useState(false);
  const cancelled = t.status === "cancelled";
  return (
    <div className="ticket-scene">
      <button type="button" className={`ticket-flip ${flipped ? "is-flipped" : ""}`} onClick={() => setFlipped((f) => !f)} aria-pressed={flipped} aria-label={`Bilhete ${lucky(t.luckyNumber)}, ${t.campaign}. Clique para ver o ${flipped ? "frente" : "verso"}.`}>
        <div className="ticket-face ticket-front" data-cancelled={cancelled || undefined} data-theme={t.theme ?? "champagne"}>
          <div className="flex items-start justify-between">
            <div><div className="tf-brand">PremiaClub</div><div className="tf-dim">{t.campaign}</div></div>
            <span className="status" data-tone={cancelled ? "bad" : "ok"}>{cancelled ? "Cancelado" : "Validado"}</span>
          </div>
          <div className={`tf-number tabular ${revealed ? "is-revealed" : ""}`}>{revealed ? lucky(t.luckyNumber) : "•••.•••"}</div>
          <div className="flex items-end justify-between gap-3">
            <div className="tf-dim">{t.partner}<br />{originLabel(t.origin)}</div>
            <div className="tf-dim text-right">Sandbox<br />sem validade comercial</div>
          </div>
        </div>
        <div className="ticket-face ticket-back">
          <dl className="tf-meta">
            <div><dt>Verificação</dt><dd className="font-mono">{t.verificationCode}</dd></div>
            <div><dt>Emitido em</dt><dd>{fmtDate(t.issuedAt, true)}</dd></div>
            <div><dt>Origem</dt><dd>{originLabel(t.origin)}</dd></div>
            <div><dt>Parceiro</dt><dd>{t.partner}</dd></div>
          </dl>
          <QrDemo code={t.verificationCode} />
        </div>
      </button>
      {onOpen && <button type="button" className="btn btn-ghost btn-sm mt-3" onClick={onOpen}>Ver histórico do bilhete</button>}
    </div>
  );
}

/** "QR" interno de demonstração: padrão determinístico do código de verificação. Não é um QR Code válido e não abre nada. */
export function QrDemo({ code }: { code: string }) {
  let x = 2166136261;
  for (const ch of code) { x ^= ch.charCodeAt(0); x = Math.imul(x, 16777619) >>> 0; }
  const next = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x; };
  const inFinder = (r: number, c: number) => (r < 3 && c < 3) || (r < 3 && c > 7) || (r > 7 && c < 3);
  const cells: [number, number][] = [];
  for (let r = 0; r < 11; r++) for (let c = 0; c < 11; c++) if (!inFinder(r, c) && next() % 5 < 2) cells.push([r, c]);
  const finders: [number, number][] = [[0, 0], [0, 8], [8, 0]];
  return (
    <svg viewBox="-1 -1 13 13" width="76" height="76" role="img" aria-label="Código interno de demonstração (não é um QR Code válido)" style={{ shapeRendering: "crispEdges" }}>
      <rect x="-1" y="-1" width="13" height="13" rx=".8" fill="#F5F7FA" />
      {finders.map(([r, c]) => <g key={`${r}${c}`}><rect x={c} y={r} width="3" height="3" fill="#080A10" /><rect x={c + 0.6} y={r + 0.6} width="1.8" height="1.8" fill="#F5F7FA" /><rect x={c + 1} y={r + 1} width="1" height="1" fill="#080A10" /></g>)}
      {cells.map(([r, c]) => <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" fill="#080A10" />)}
    </svg>
  );
}
