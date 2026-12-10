"use client";
import { useState } from "react";
import { Empty, ErrorBox, PageHead, SkeletonRows, useAction, useLoad } from "@/components/admin/ui";
import { api, fmtDate, lucky } from "@/lib/api";

type Ref = { id: string; status: "pending" | "confirmed" | "rejected"; contractRef: string; createdAt: string; decidedAt: string | null; campaign: string; referrer: string; code: string | null; luckyNumber: number | null };
const ST: Record<string, [string, string]> = { pending: ["Aguardando", "warn"], confirmed: ["Confirmada", "ok"], rejected: ["Recusada", "bad"] };

/**
 * Indique um amigo. No sandbox não há ligação com o cadastro da empresa, então a indicação é registrada aqui:
 * código de quem indicou + contrato novo do amigo. Ao confirmar, o número extra sai pelo motor de emissão.
 */
export default function Indicacoes() {
  const list = useLoad<{ items: Ref[] }>("/api/v1/referrals");
  const camps = useLoad<{ items: { id: string; title: string; state: string }[] }>("/api/v1/campaigns?state=ACTIVE");
  const act = useAction();
  const [code, setCode] = useState(""); const [contract, setContract] = useState(""); const [campaignId, setCampaignId] = useState("");
  const cid = campaignId || camps.data?.items[0]?.id || "";
  return (
    <>
      <PageHead title="Indicações" desc="Registre o contrato novo do amigo com o código de quem indicou. A confirmação emite 1 número extra (até 5 por campanha para cada pessoa)." />
      <form className="panel panel-pad grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.4fr)_auto] md:items-end" onSubmit={async (e) => {
        e.preventDefault();
        if (await act.run(() => api("/api/v1/referrals", { body: { code, contractRef: contract.trim(), campaignId: cid } }), "Indicação registrada. Confirme abaixo.")) { setCode(""); setContract(""); list.reload(); }
      }}>
        <div className="field"><label htmlFor="r-code">Código de quem indicou</label><input id="r-code" className="input tabular" required maxLength={12} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /></div>
        <div className="field"><label htmlFor="r-ctr">Contrato novo do amigo</label><input id="r-ctr" className="input" required maxLength={80} pattern="[A-Za-z0-9._\-]{2,80}" value={contract} onChange={(e) => setContract(e.target.value)} /></div>
        <div className="field"><label htmlFor="r-camp">Campanha que recebe o número</label><select id="r-camp" className="select" value={cid} onChange={(e) => setCampaignId(e.target.value)}>{camps.data?.items.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></div>
        <button className="btn btn-gold" disabled={act.busy || !cid}>Registrar</button>
      </form>
      <section className="panel mt-6">
        {list.error ? <ErrorBox msg={list.error} retry={list.reload} /> : !list.data ? <SkeletonRows /> : !list.data.items.length ? <Empty title="Nenhuma indicação registrada" /> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Registrada</th><th>Quem indicou</th><th>Contrato novo</th><th>Campanha</th><th>Situação</th><th><span className="sr-only">Ações</span></th></tr></thead>
            <tbody>{list.data.items.map((r) => (
              <tr key={r.id}>
                <td className="small">{fmtDate(r.createdAt, true)}</td><td>{r.referrer}<span className="small block font-mono">{r.code}</span></td><td className="font-mono text-xs">{r.contractRef}</td><td>{r.campaign}</td>
                <td><span className="status" data-tone={ST[r.status]?.[1]}>{ST[r.status]?.[0]}</span>{r.luckyNumber != null && <span className="tabular block font-semibold" style={{ color: "var(--gold)" }}>{lucky(r.luckyNumber)}</span>}</td>
                <td className="text-right whitespace-nowrap">{r.status === "pending" && <>
                  <button className="btn btn-gold btn-sm" disabled={act.busy} onClick={async () => { if (await act.run(() => api(`/api/v1/referrals/${r.id}/decide`, { body: { decision: "confirm" } }), (x: any) => `Confirmada: número ${x.luckyNumber != null ? lucky(x.luckyNumber) : ""} emitido.`)) list.reload(); }}>Confirmar</button>{" "}
                  <button className="btn btn-ghost btn-sm" disabled={act.busy} onClick={async () => { if (await act.run(() => api(`/api/v1/referrals/${r.id}/decide`, { body: { decision: "reject" } }), "Indicação recusada.")) list.reload(); }}>Recusar</button>
                </>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
      {act.node}
    </>
  );
}
