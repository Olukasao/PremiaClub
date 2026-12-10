"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PageHead, useAction, useLoad } from "@/components/admin/ui";
import { TicketCard } from "@/components/TicketCard";
import { api, fmtDate } from "@/lib/api";

const STEPS = ["Informações gerais", "Identidade visual", "Prêmios", "Empresas associadas", "Elegibilidade", "Bilhetes", "Apuração", "Regulamento", "Preview", "Validação"];
const KINDS: [string, string][] = [["LOYALTY", "Fidelidade"], ["FREE_PROMO", "Promocional gratuita"], ["PARTNER_EXCLUSIVE", "Exclusiva de parceiro"], ["COLLECTIVE", "Coletiva"], ["INSTITUTIONAL", "Institucional"], ["SEASONAL", "Sazonal"], ["SANDBOX_EXPERIMENT", "Experimento de sandbox"]];
const IMAGES = ["/prizes/console.svg", "/prizes/phone.svg", "/prizes/tv.svg", "/prizes/setup.svg", "/prizes/moto.svg", "/prizes/ticket.svg"];
const iso = (v: string) => (v ? new Date(v).toISOString() : null);

export default function NovaCampanha() {
  const router = useRouter();
  const tenants = useLoad<{ items: any[] }>("/api/v1/tenants");
  const act = useAction();
  const [step, setStep] = useState(0);
  const [id, setId] = useState<string | null>(null);
  const [gate, setGate] = useState<any>(null);
  const [savedReg, setSavedReg] = useState("");
  const [f, setF] = useState({
    tenantId: "", title: "", slug: "", summary: "", kind: "LOYALTY", visualTheme: "champagne", heroImage: IMAGES[0]!,
    prizes: [{ name: "", description: "", value: "" }], partners: [] as string[],
    paymentWindow: "on_or_before_due", earlyDays: 1, ticketsPerInvoice: 1, streak: true, streakMonths: 3, streakExtra: 1, requireFullPayment: true, useClearingDate: false,
    maxTickets: 100000, perCustomer: 12, perContract: 12, startsAt: "", endsAt: "", drawAt: "", winners: 1, regulation: "",
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const tenantId = f.tenantId || tenants.data?.items[0]?.id || "";

  async function save() {
    return act.run(async () => {
      let cid = id;
      const base = { title: f.title, summary: f.summary, kind: f.kind, visualTheme: f.visualTheme, heroImage: f.heroImage, startsAt: iso(f.startsAt), endsAt: iso(f.endsAt), drawAt: iso(f.drawAt), maxTickets: Number(f.maxTickets), winnersCount: Number(f.winners) };
      if (!cid) { cid = (await api<{ id: string }>("/api/v1/campaigns", { body: { ...base, tenantId, slug: f.slug } })).id; setId(cid); }
      else await api(`/api/v1/campaigns/${cid}`, { method: "PATCH", body: base });
      for (const [i, p] of f.prizes.entries()) if (p.name.trim().length >= 2) await api(`/api/v1/campaigns/${cid}/prizes`, { body: { position: i + 1, name: p.name, ...(p.description ? { description: p.description } : {}), image: f.heroImage, ...(p.value ? { referenceValueCents: Math.round(Number(p.value.replace(",", ".")) * 100) } : {}) } });
      for (const t of f.partners) await api(`/api/v1/campaigns/${cid}/partners`, { body: { tenantId: t } });
      const config = { paymentWindow: f.paymentWindow, earlyDays: Number(f.earlyDays), ticketsPerInvoice: Number(f.ticketsPerInvoice), streakBonus: f.streak ? { months: Number(f.streakMonths), extraTickets: Number(f.streakExtra) } : null, maxTicketsPerCustomer: Number(f.perCustomer), maxTicketsPerContract: Number(f.perContract), requireFullPayment: f.requireFullPayment, useClearingDate: f.useClearingDate, eligibleContractPrefixes: [] };
      for (const t of [tenantId, ...f.partners]) await api(`/api/v1/campaigns/${cid}/rules`, { body: { ruleTag: f.kind === "SANDBOX_EXPERIMENT" ? "lab_checkout" : "on_time_invoice", tenantId: t, source: f.kind === "SANDBOX_EXPERIMENT" ? "sandbox_order" : "partner_payment", config } });
      if (f.regulation.length >= 50 && f.regulation !== savedReg) { await api(`/api/v1/campaigns/${cid}/regulations`, { body: { body: f.regulation } }); setSavedReg(f.regulation); }
      const d = await api<any>(`/api/v1/campaigns/${cid}`); setGate(d.compliance);
      return cid;
    }, "Rascunho salvo.");
  }

  const canSaveFirst = tenantId && f.title.length >= 3 && /^[a-z0-9-]{3,80}$/.test(f.slug) && f.summary.length >= 3;
  return (
    <>
      <PageHead title="Nova campanha" desc="Salve o rascunho a qualquer momento. A campanha nasce em Rascunho e só avança pela máquina de estados." actions={<><button className="btn btn-ghost btn-sm" disabled={!canSaveFirst || act.busy} onClick={save}>Salvar rascunho</button>{id && <button className="btn btn-gold btn-sm" onClick={() => router.push(`/admin/campanhas/${id}`)}>Abrir campanha</button>}</>} />
      <div className="editor-grid">
        <nav aria-label="Etapas"><ol className="stepper">{STEPS.map((s, i) => <li key={s}><button aria-current={step === i ? "step" : undefined} onClick={() => setStep(i)}><span className="n tabular">{i + 1}</span>{s}</button></li>)}</ol></nav>
        <section className="panel panel-pad grid content-start gap-5" aria-labelledby="step-title">
          <h2 id="step-title" className="h3">{STEPS[step]}</h2>
          {step === 0 && <>
            <div className="field"><label htmlFor="t">Empresa responsável</label><select id="t" className="select" value={tenantId} onChange={(e) => set({ tenantId: e.target.value })}>{tenants.data?.items.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
            <div className="field"><label htmlFor="ti">Título</label><input id="ti" className="input" value={f.title} maxLength={140} onChange={(e) => set({ title: e.target.value, ...(id ? {} : { slug: e.target.value.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) }) })} /></div>
            <div className="field"><label htmlFor="sl">Endereço (slug)</label><input id="sl" className="input" value={f.slug} disabled={!!id} onChange={(e) => set({ slug: e.target.value })} /></div>
            <div className="field"><label htmlFor="su">Resumo</label><textarea id="su" className="textarea" maxLength={400} value={f.summary} onChange={(e) => set({ summary: e.target.value })} /></div>
            <div className="field"><label htmlFor="k">Modalidade</label><select id="k" className="select" value={f.kind} onChange={(e) => set({ kind: e.target.value })}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          </>}
          {step === 1 && <>
            <div className="field"><label htmlFor="th">Tema do bilhete</label><select id="th" className="select" value={f.visualTheme} onChange={(e) => set({ visualTheme: e.target.value })}><option value="champagne">Champagne</option><option value="electric">Elétrico</option><option value="midnight">Meia-noite</option><option value="aurora">Aurora</option></select></div>
            <fieldset><legend className="small mb-2">Ilustração do prêmio</legend><div className="flex flex-wrap gap-3">{IMAGES.map((img) => <label key={img} className="cursor-pointer"><input type="radio" name="img" className="sr-only" checked={f.heroImage === img} onChange={() => set({ heroImage: img })} /><img src={img} alt={img.split("/").pop()} width={120} height={90} className="rounded-md" style={{ outline: f.heroImage === img ? "2px solid var(--gold)" : "1px solid var(--line)", outlineOffset: 2 }} /></label>)}</div></fieldset>
          </>}
          {step === 2 && <>
            {f.prizes.map((p, i) => <div key={i} className="grid gap-3 md:grid-cols-3">
              <input aria-label={`Nome do prêmio ${i + 1}`} className="input" placeholder={`${i + 1}º prêmio`} value={p.name} onChange={(e) => set({ prizes: f.prizes.map((x, j) => j === i ? { ...x, name: e.target.value } : x) })} />
              <input aria-label={`Descrição do prêmio ${i + 1}`} className="input" placeholder="Descrição" value={p.description} onChange={(e) => set({ prizes: f.prizes.map((x, j) => j === i ? { ...x, description: e.target.value } : x) })} />
              <input aria-label={`Valor de referência do prêmio ${i + 1}`} className="input" placeholder="Valor de referência (R$, fictício)" inputMode="decimal" value={p.value} onChange={(e) => set({ prizes: f.prizes.map((x, j) => j === i ? { ...x, value: e.target.value } : x) })} />
            </div>)}
            <button className="btn btn-ghost btn-sm justify-self-start" onClick={() => set({ prizes: [...f.prizes, { name: "", description: "", value: "" }], winners: f.prizes.length + 1 })}>Adicionar prêmio</button>
          </>}
          {step === 3 && <>
            <p className="small">A empresa responsável participa automaticamente. Marque empresas aderentes para campanhas coletivas — cada uma emite números pelos próprios eventos.</p>
            {tenants.data?.items.filter((t) => t.id !== tenantId).map((t) => <label key={t.id} className="flex items-center gap-3 text-sm"><input type="checkbox" checked={f.partners.includes(t.id)} onChange={(e) => set({ partners: e.target.checked ? [...f.partners, t.id] : f.partners.filter((x) => x !== t.id) })} />{t.name}</label>)}
          </>}
          {step === 4 && <>
            <div className="field"><label htmlFor="pw">Quando o pagamento conta</label><select id="pw" className="select" value={f.paymentWindow} onChange={(e) => set({ paymentWindow: e.target.value })}><option value="on_or_before_due">Até o vencimento (padrão)</option><option value="early_only">Somente antecipado</option><option value="exactly_on_due">Exatamente no vencimento</option></select></div>
            {f.paymentWindow === "early_only" && <div className="field"><label htmlFor="ed">Dias de antecedência</label><input id="ed" type="number" min={1} max={60} className="input" value={f.earlyDays} onChange={(e) => set({ earlyDays: +e.target.value })} /></div>}
            <div className="field"><label htmlFor="tpi">Números por fatura</label><input id="tpi" type="number" min={1} max={10} className="input" value={f.ticketsPerInvoice} onChange={(e) => set({ ticketsPerInvoice: +e.target.value })} /></div>
            <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={f.streak} onChange={(e) => set({ streak: e.target.checked })} />Bônus por meses seguidos em dia</label>
            {f.streak && <div className="grid gap-3 md:grid-cols-2"><div className="field"><label htmlFor="sm">A cada quantos meses</label><input id="sm" type="number" min={2} max={24} className="input" value={f.streakMonths} onChange={(e) => set({ streakMonths: +e.target.value })} /></div><div className="field"><label htmlFor="se">Números extras</label><input id="se" type="number" min={1} max={10} className="input" value={f.streakExtra} onChange={(e) => set({ streakExtra: +e.target.value })} /></div></div>}
            <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={f.requireFullPayment} onChange={(e) => set({ requireFullPayment: e.target.checked })} />Exigir pagamento integral (parcial não conta)</label>
            <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={f.useClearingDate} onChange={(e) => set({ useClearingDate: e.target.checked })} />Usar a data de compensação em vez da data do pagamento</label>
            <p className="small">Datas comparadas no horário de Brasília. Renegociadas não contam; estornos cancelam o número.</p>
          </>}
          {step === 5 && <div className="grid gap-4 md:grid-cols-3">
            <div className="field"><label htmlFor="mt">Máximo de números na campanha</label><input id="mt" type="number" min={1} max={1000000} className="input" value={f.maxTickets} onChange={(e) => set({ maxTickets: +e.target.value })} /></div>
            <div className="field"><label htmlFor="pc">Limite por participante</label><input id="pc" type="number" min={1} className="input" value={f.perCustomer} onChange={(e) => set({ perCustomer: +e.target.value })} /></div>
            <div className="field"><label htmlFor="pk">Limite por contrato</label><input id="pk" type="number" min={1} className="input" value={f.perContract} onChange={(e) => set({ perContract: +e.target.value })} /></div>
          </div>}
          {step === 6 && <div className="grid gap-4 md:grid-cols-2">
            <div className="field"><label htmlFor="sa">Início das participações</label><input id="sa" type="datetime-local" className="input" value={f.startsAt} onChange={(e) => set({ startsAt: e.target.value })} /></div>
            <div className="field"><label htmlFor="ea">Fim das participações</label><input id="ea" type="datetime-local" className="input" value={f.endsAt} onChange={(e) => set({ endsAt: e.target.value })} /></div>
            <div className="field"><label htmlFor="da">Data da apuração</label><input id="da" type="datetime-local" className="input" value={f.drawAt} onChange={(e) => set({ drawAt: e.target.value })} /></div>
            <div className="field"><label htmlFor="wc">Contemplados</label><input id="wc" type="number" min={1} max={20} className="input" value={f.winners} onChange={(e) => set({ winners: +e.target.value })} /></div>
            <p className="small md:col-span-2">Método: CSPRNG sobre snapshot congelado (demonstração). Modalidades oficiais, como a Loteria Federal, ficam preparadas na interface do motor, mas não implementadas sem regulamento aprovado.</p>
          </div>}
          {step === 7 && <div className="field"><label htmlFor="rg">Texto do regulamento (versão 1)</label><textarea id="rg" className="textarea" style={{ minHeight: 260 }} value={f.regulation} onChange={(e) => set({ regulation: e.target.value })} placeholder="Mínimo de 50 caracteres. Cada publicação vira uma nova versão com hash." /></div>}
          {step === 8 && <div className="grid items-center gap-8 md:grid-cols-2">
            <TicketCard t={{ id: "p", luckyNumber: 47829, campaign: f.title || "Sua campanha", partner: tenants.data?.items.find((t) => t.id === tenantId)?.name ?? "", origin: f.kind === "SANDBOX_EXPERIMENT" ? "sandbox_order" : "partner_payment", status: "valid", issuedAt: new Date().toISOString(), verificationCode: "PREVIEW00000", theme: f.visualTheme }} />
            <dl className="kv"><dt>Título</dt><dd>{f.title || "—"}</dd><dt>Prêmios</dt><dd>{f.prizes.filter((p) => p.name).map((p) => p.name).join(", ") || "—"}</dd><dt>Período</dt><dd>{f.startsAt ? fmtDate(f.startsAt) : "—"} até {f.endsAt ? fmtDate(f.endsAt) : "—"}</dd><dt>Apuração</dt><dd>{f.drawAt ? fmtDate(f.drawAt, true) : "—"}</dd><dt>Regra</dt><dd>{f.ticketsPerInvoice} número(s) por fatura {f.paymentWindow === "on_or_before_due" ? "paga até o vencimento" : f.paymentWindow === "early_only" ? `paga com ${f.earlyDays} dia(s) de antecedência` : "paga no vencimento"}</dd></dl>
          </div>}
          {step === 9 && <>
            {!gate ? <p className="body">Salve o rascunho para rodar a validação no servidor.</p> : <>
              <div className="gate" data-ok={gate.sandboxValidation.ok || undefined}><strong>{gate.sandboxValidation.ok ? "Pronta para teste e agendamento no sandbox" : "Ainda falta"}</strong>{!gate.sandboxValidation.ok && <ul className="small mt-1 list-disc pl-4">{gate.sandboxValidation.missing.map((m: string) => <li key={m}>{m}</li>)}</ul>}</div>
              <div className="gate gate-bad"><strong>Publicação real bloqueada</strong><p className="small mt-1">{gate.productionBlockedReason}</p></div>
            </>}
            <button className="btn btn-gold justify-self-start" disabled={!canSaveFirst || act.busy} onClick={save}>Salvar e validar</button>
          </>}
          <div className="mt-2 flex justify-between border-t pt-4" style={{ borderColor: "var(--line)" }}>
            <button className="btn btn-ghost btn-sm" disabled={step === 0} onClick={() => setStep(step - 1)}>Voltar</button>
            {step < STEPS.length - 1 && <button className="btn btn-volt btn-sm" onClick={() => setStep(step + 1)}>Continuar</button>}
          </div>
        </section>
      </div>
      {act.node}
    </>
  );
}
