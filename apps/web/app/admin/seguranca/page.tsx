"use client";
import { ErrorBox, PageHead, SkeletonRows, useAction, useLoad } from "@/components/admin/ui";
import { api, fmtDate } from "@/lib/api";
import { useState } from "react";

const SEV: Record<string, string> = { info: "", warning: "warn", high: "bad", critical: "bad" };
export default function Seguranca() {
  const { data, error, reload } = useLoad<any>("/api/v1/security/events");
  const [chain, setChain] = useState<any>(null);
  const act = useAction();
  if (error) return <ErrorBox msg={error} retry={reload} />;
  return (
    <>
      <PageHead title="Segurança" desc="Flags travadas, eventos de segurança e verificação da trilha de auditoria." actions={<button className="btn btn-ghost btn-sm" disabled={act.busy} onClick={async () => setChain(await act.run(() => api("/api/v1/audit/verify")))}>Verificar trilha de auditoria</button>} />
      {chain && <div className={`gate mb-5 ${chain.ok ? "" : "gate-bad"}`} data-ok={chain.ok || undefined} role="status"><strong>{chain.ok ? `Trilha íntegra: ${chain.checked.toLocaleString("pt-BR")} registros conferidos` : `Trilha quebrada no registro ${chain.brokenAt}`}</strong><p className="small mt-1">Cada registro carrega o HMAC do anterior. Integridade em nível de aplicação — veja as limitações documentadas.</p></div>}
      {!data ? <div className="panel"><SkeletonRows /></div> : <div className="grid-3">
        <section className="panel"><div className="panel-title">Eventos de segurança</div>{data.items.length ? <div className="table-wrap"><table className="table"><tbody>{data.items.map((e: any) => <tr key={e.id}><td className="small whitespace-nowrap">{fmtDate(e.created_at, true)}</td><td><span className="status" data-tone={SEV[e.severity]}>{e.severity}</span></td><td>{e.kind}</td><td className="small font-mono">{e.detail ? JSON.stringify(e.detail).slice(0, 90) : ""}</td></tr>)}</tbody></table></div> : <p className="small panel-pad">Nenhum evento.</p>}</section>
        <section className="panel"><div className="panel-title">Feature flags</div><ul className="panel-pad grid gap-2">{data.flags.map((f: any) => <li key={f.flag} className="flex items-center justify-between gap-3 text-sm"><span className="min-w-0 break-all font-mono text-xs">{f.flag}</span><span className="shrink-0 status" data-tone="bad">Desligada · travada</span></li>)}</ul><p className="small px-6 pb-5">Travadas no banco (CHECK) e no processo: se qualquer uma for ligada no .env, a API se recusa a iniciar. Os providers reais nem existem no código.</p></section>
      </div>}
      {act.node}
    </>
  );
}
