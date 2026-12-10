"use client";
import { useState } from "react";
import { Empty, ErrorBox, PageHead, SkeletonRows, useAction, useLoad } from "@/components/admin/ui";
import { api, fmtDate, lucky } from "@/lib/api";

type Story = { quote: string | null; deliveredAt: string | null; consentAt: string; consentNote: string; photo: string | null };
type Winner = { id: string; alias: string; campaign: string; position: number; luckyNumber: number; prize: string | null; executedAt: string; story: Story | null };

/** Ganhadores e entregas: depoimento e foto aparecem no site só com a autorização registrada aqui. */
export default function GanhadoresAdmin() {
  const { data, error, reload } = useLoad<{ items: Winner[] }>("/api/v1/winners");
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <PageHead title="Ganhadores e entregas" desc="Registre a entrega do prêmio. Depoimento e foto só vão para a página Ganhadores com a autorização de quem ganhou." />
      <section className="panel">
        {error ? <ErrorBox msg={error} retry={reload} /> : !data ? <SkeletonRows /> : !data.items.length ? <Empty title="Nenhum ganhador ainda">Os ganhadores aparecem aqui depois da apuração.</Empty> : (
          <ul className="grid">
            {data.items.map((w) => (
              <li key={w.id} className="admin-row">
                <div className="admin-row-head">
                  <div><strong className="tabular" style={{ color: "var(--gold)" }}>{lucky(w.luckyNumber)}</strong> <span>{w.alias}</span><div className="small">{w.prize ?? `${w.position}º prêmio`}, {w.campaign}, apurada em {fmtDate(w.executedAt)}</div></div>
                  <div className="flex items-center gap-3">
                    <span className="status" data-tone={w.story ? "ok" : ""}>{w.story ? (w.story.photo ? "Com foto" : "Com depoimento") : "Sem registro"}</span>
                    <button className="btn btn-ghost btn-sm" aria-expanded={open === w.id} onClick={() => setOpen(open === w.id ? null : w.id)}>{w.story ? "Editar" : "Registrar entrega"}</button>
                  </div>
                </div>
                {open === w.id && <StoryForm w={w} onSaved={() => { setOpen(null); reload(); }} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function StoryForm({ w, onSaved }: { w: Winner; onSaved: () => void }) {
  const act = useAction();
  const [consent, setConsent] = useState(!!w.story);
  const [note, setNote] = useState(w.story?.consentNote ?? "");
  const [quote, setQuote] = useState(w.story?.quote ?? "");
  const [day, setDay] = useState(w.story?.deliveredAt ? String(w.story.deliveredAt).slice(0, 10) : "");
  const [photo, setPhoto] = useState<string | null | undefined>(undefined); // undefined = manter; null = tirar
  const [preview, setPreview] = useState<string | null>(w.story?.photo ?? null);
  const [err, setErr] = useState("");
  function pick(f: File | undefined) {
    setErr(""); if (!f) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(f.type)) { setErr("Use uma foto JPG, PNG ou WebP."); return; }
    if (f.size > 2 * 1024 * 1024) { setErr("A foto pode ter até 2 MB."); return; }
    const r = new FileReader();
    r.onload = () => { const s = String(r.result); setPreview(s); setPhoto(s.slice(s.indexOf(",") + 1)); };
    r.readAsDataURL(f);
  }
  return (
    <form className="admin-row-body grid gap-4" onSubmit={async (e) => {
      e.preventDefault();
      const r = await act.run(() => api(`/api/v1/winners/${w.id}/story`, { method: "PUT", body: { consent: true, consentNote: note, quote: quote || null, deliveredAt: day || null, ...(photo !== undefined ? { photoBase64: photo } : {}) } }), "Entrega registrada.");
      if (r) onSaved();
    }}>
      <label className="flex items-start gap-3"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" /><span><b>{w.alias} autorizou publicar o depoimento e a foto.</b><span className="small block">Sem esta autorização, nada é salvo nem publicado.</span></span></label>
      <div className="field"><label htmlFor={`n-${w.id}`}>Como a autorização foi dada</label><input id={`n-${w.id}`} className="input" required minLength={5} maxLength={200} placeholder="Ex.: termo assinado na entrega, 10/02" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <div className="field"><label htmlFor={`q-${w.id}`}>Depoimento (opcional)</label><textarea id={`q-${w.id}`} className="textarea" maxLength={400} value={quote} onChange={(e) => setQuote(e.target.value)} /></div>
      <div className="field" style={{ maxWidth: 220 }}><label htmlFor={`d-${w.id}`}>Dia da entrega</label><input id={`d-${w.id}`} type="date" className="input" value={day} onChange={(e) => setDay(e.target.value)} /></div>
      <div className="field"><label htmlFor={`f-${w.id}`}>Foto da entrega (opcional, até 2 MB)</label><input id={`f-${w.id}`} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => pick(e.target.files?.[0])} /></div>
      {preview && <div className="flex items-end gap-3"><img src={preview} alt="" style={{ width: 160, borderRadius: 10 }} /><button type="button" className="btn btn-ghost btn-sm" onClick={() => { setPreview(null); setPhoto(null); }}>Tirar foto</button></div>}
      {err && <p className="error-text">{err}</p>}
      <div className="flex flex-wrap gap-3">
        <button className="btn btn-gold btn-sm" disabled={!consent || note.trim().length < 5 || act.busy}>Salvar</button>
        {w.story && <button type="button" className="btn btn-danger btn-sm" disabled={act.busy} onClick={async () => { if (await act.run(() => api(`/api/v1/winners/${w.id}/story`, { method: "DELETE" }), "Registro removido do site.")) onSaved(); }}>Remover do site</button>}
      </div>
      {act.node}
    </form>
  );
}
