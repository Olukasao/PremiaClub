"use client";
import { useEffect, useState } from "react";
import { PageHead, useAction, useLoad } from "@/components/admin/ui";
import { api, fmtDate } from "@/lib/api";

const PAGES: [string, string][] = [["home", "Homepage"], ["faq", "FAQ"], ["parceiros", "Seção de parceiros"], ["termos", "Termos de uso"], ["privacidade", "Política de privacidade"], ["regulamentos", "Regulamentos (índice)"]];
export default function Conteudo() {
  const { data, reload } = useLoad<{ items: any[] }>("/api/v1/content");
  const act = useAction();
  const [slug, setSlug] = useState("home");
  const [title, setTitle] = useState(""); const [text, setText] = useState(""); const [faq, setFaq] = useState<{ q: string; a: string }[]>([]);
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    const d = data?.items.find((x) => x.slug === slug && x.status === "draft") ?? data?.items.find((x) => x.slug === slug);
    const body = d ? (typeof d.body === "string" ? JSON.parse(d.body) : d.body) : {};
    setTitle(d?.title ?? PAGES.find(([s]) => s === slug)?.[1] ?? ""); setText(body.text ?? ""); setFaq(body.items ?? []);
  }, [slug, data]);
  const save = (publish: boolean) => act.run(() => api(`/api/v1/content/${slug}`, { method: "PUT", body: { title, body: slug === "faq" ? { items: faq.filter((f) => f.q && f.a) } : { text }, publish } }), publish ? "Publicado no sandbox." : "Rascunho salvo.").then(reload);
  const versions = data?.items.filter((x) => x.slug === slug) ?? [];
  return (
    <>
      <PageHead title="Conteúdo" desc="Rascunhos ficam privados; a pré-visualização mostra como o texto vai aparecer antes de publicar no sandbox." />
      <div className="editor-grid">
        <nav aria-label="Páginas"><ul className="stepper">{PAGES.map(([s, l]) => <li key={s}><button aria-current={slug === s ? "step" : undefined} onClick={() => { setSlug(s); setPreview(false); }}>{l}</button></li>)}</ul></nav>
        <section className="panel panel-pad grid content-start gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3"><div className="pill-tabs" role="group" aria-label="Modo"><button aria-pressed={!preview} onClick={() => setPreview(false)}>Editar</button><button aria-pressed={preview} onClick={() => setPreview(true)}>Pré-visualizar</button></div><span className="small">{versions.map((v) => `${v.status === "draft" ? "Rascunho" : "Publicado"} v${v.version} (${fmtDate(v.updated_at, true)})`).join(" · ") || "Ainda não editado"}</span></div>
          {!preview ? <>
            <div className="field"><label htmlFor="ct">Título</label><input id="ct" className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
            {slug === "faq" ? <div className="grid gap-3">{faq.map((f, i) => <div key={i} className="grid gap-2 border-b pb-3" style={{ borderColor: "var(--line)" }}><input aria-label={`Pergunta ${i + 1}`} className="input" placeholder="Pergunta" value={f.q} onChange={(e) => setFaq(faq.map((x, j) => j === i ? { ...x, q: e.target.value } : x))} /><textarea aria-label={`Resposta ${i + 1}`} className="textarea" style={{ minHeight: 80 }} placeholder="Resposta" value={f.a} onChange={(e) => setFaq(faq.map((x, j) => j === i ? { ...x, a: e.target.value } : x))} /></div>)}<button className="btn btn-ghost btn-sm justify-self-start" onClick={() => setFaq([...faq, { q: "", a: "" }])}>Adicionar pergunta</button></div>
              : <div className="field"><label htmlFor="cx">Texto</label><textarea id="cx" className="textarea" style={{ minHeight: 260 }} value={text} onChange={(e) => setText(e.target.value)} /></div>}
          </> : <article className="rounded-md p-8" style={{ background: "var(--ink)", color: "var(--paper)" }}><h2 className="h2">{title}</h2>{slug === "faq" ? <div className="faq mt-6">{faq.map((f, i) => <details key={i} open={i === 0}><summary>{f.q}</summary><p className="body">{f.a}</p></details>)}</div> : <div className="body mt-5 whitespace-pre-wrap">{text || "Sem texto ainda."}</div>}</article>}
          <div className="flex flex-wrap gap-2"><button className="btn btn-ghost btn-sm" disabled={act.busy} onClick={() => save(false)}>Salvar rascunho</button><button className="btn btn-gold btn-sm" disabled={act.busy} onClick={() => save(true)}>Publicar no sandbox</button></div>
        </section>
      </div>
      {act.node}
    </>
  );
}
