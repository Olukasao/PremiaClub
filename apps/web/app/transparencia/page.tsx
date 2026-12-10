"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PublicPage } from "@/components/site/SiteChrome";
import { fmtDate, lucky, num } from "@/lib/api";
import { pub, usePublic, type PublicDrawRow } from "@/lib/public";

type Proof = {
  campaign: { id: string; title: string }; algorithm: string; executedAt: string;
  snapshot: { sha256: string; entries: number }; reportSha256: string;
  numbers: number[]; picks: { position: number; luckyNumber: number; randomBytesHex: string }[];
};
type Step = { position: number; poolSize: number; value: number; index: number; got: number; expected: number; ok: boolean };

/** Refaz o sorteio no navegador: mesma lista travada, mesmos bytes sorteados, mesma conta do servidor. */
function replay(p: Proof): Step[] {
  const pool = [...p.numbers]; const out: Step[] = [];
  for (const pick of p.picks) {
    const n = pool.length, value = parseInt(pick.randomBytesHex.slice(0, 12), 16);
    const index = value % n; const got = pool.splice(index, 1)[0] ?? -1;
    out.push({ position: pick.position, poolSize: n, value, index, got, expected: pick.luckyNumber, ok: got === pick.luckyNumber && value < 2 ** 48 - (2 ** 48 % n) });
  }
  return out;
}

const STEPS = [
  ["A campanha fecha", "No fim do período, ninguém mais ganha números. Os números válidos ficam numa lista, em ordem crescente."],
  ["A lista é travada", "O sistema calcula a impressão digital da lista (SHA-256). Se um único número mudasse depois disso, a impressão digital seria outra e a apuração seria bloqueada."],
  ["O sorteio usa um gerador que ninguém controla", "Para cada prêmio, o computador tira 6 bytes do gerador criptográfico do sistema e transforma em uma posição da lista. O número daquela posição ganha e sai da lista antes do próximo prêmio."],
  ["Tudo fica registrado", "Os bytes sorteados, a lista e o resultado são gravados juntos e publicados aqui. Cada campanha só pode ser apurada uma vez, e o sistema não tem nenhum campo para escolher ou trocar ganhador."],
];

export default function Transparencia() {
  const { data } = usePublic<{ items: PublicDrawRow[] }>("draws");
  const drawn = (data?.items ?? []).filter((r) => r.draw);
  const [sel, setSel] = useState("");
  const [proof, setProof] = useState<Proof | null>(null);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { const q = new URLSearchParams(location.search).get("campanha"); if (q) setSel(q); }, []);
  useEffect(() => { if (!sel && drawn[0]) setSel(drawn[0].campaign.id); }, [drawn, sel]);
  useEffect(() => {
    if (!sel) return; setProof(null); setSteps(null); setErr("");
    pub<Proof>(`draws/${sel}/proof`).then(setProof).catch((e) => setErr(e.message));
  }, [sel]);
  return (
    <PublicPage title="Como o sorteio é feito" intro="Em quatro passos, e com um verificador para você refazer a conta de qualquer sorteio já realizado.">
      <section className="page-section">
        <div className="wrap grid gap-14">
          <ol className="howdraw">
            {STEPS.map(([t, d], i) => <li key={t}><span className="howdraw-n" aria-hidden="true">{i + 1}</span><div><h2 className="h3">{t}</h2><p className="body mt-2">{d}</p></div></li>)}
          </ol>

          <div className="verify" aria-labelledby="ver-h">
            <div>
              <h2 id="ver-h" className="h2">Refaça um sorteio</h2>
              <p className="body mt-3" style={{ maxWidth: "62ch" }}>Escolha uma campanha apurada. O seu navegador baixa a lista travada e os bytes sorteados e repete a conta sozinho, sem depender do nosso servidor para dizer quem ganhou.</p>
            </div>
            {data && drawn.length === 0 && <p className="body">Nenhum sorteio realizado ainda.</p>}
            {drawn.length > 0 && (
              <div className="field" style={{ maxWidth: 380 }}>
                <label htmlFor="v-camp">Campanha</label>
                <select id="v-camp" className="select" value={sel} onChange={(e) => setSel(e.target.value)}>{drawn.map((r) => <option key={r.campaign.id} value={r.campaign.id}>{r.campaign.title}</option>)}</select>
              </div>
            )}
            {err && <p className="error-text">{err}</p>}
            {proof && (
              <div className="panel panel-pad grid gap-5">
                <dl className="draw-proof">
                  <dt>Apurada em</dt><dd>{fmtDate(proof.executedAt, true)}</dd>
                  <dt>Números na lista</dt><dd>{num(proof.numbers.length)} (registro: {num(proof.snapshot.entries)})</dd>
                  <dt>Impressão digital da lista</dt><dd>{proof.snapshot.sha256}</dd>
                  <dt>Impressão digital do relatório</dt><dd>{proof.reportSha256}</dd>
                </dl>
                <div><button className="btn btn-gold" onClick={() => setSteps(replay(proof))}>Refazer o sorteio no meu navegador</button></div>
                {steps && (
                  <>
                    <div className="table-wrap"><table className="table">
                      <thead><tr><th>Prêmio</th><th>Números na lista</th><th>Bytes sorteados</th><th>Posição na lista</th><th>Número</th><th>Confere?</th></tr></thead>
                      <tbody>{steps.map((s, i) => <tr key={s.position}><td>{s.position}º</td><td className="tabular">{num(s.poolSize)}</td><td className="font-mono text-xs">{proof.picks[i]!.randomBytesHex.slice(0, 12)}</td><td className="tabular">{num(s.index + 1)}</td><td className="tabular font-semibold">{lucky(s.got)}</td><td><span className="status" data-tone={s.ok ? "ok" : "bad"}>{s.ok ? "Sim" : "Não"}</span></td></tr>)}</tbody>
                    </table></div>
                    <p className="body" role="status">{steps.every((s) => s.ok) ? `Conferido: a conta feita aqui chegou aos mesmos ${steps.length} números publicados.` : "Atenção: a conta não bateu com o resultado publicado."}</p>
                    <p className="small">Como a conta funciona: os 6 bytes viram um número inteiro; o resto da divisão desse número pelo tamanho da lista dá a posição sorteada. Valores muito altos são descartados antes, para nenhuma posição ter mais chance que outra.</p>
                  </>
                )}
              </div>
            )}
            <p className="small">O que isso prova: que o resultado publicado sai exatamente da lista travada e dos bytes registrados. O que não prova sozinho: que os bytes vieram do gerador naquele momento. Por isso, campanhas reais precisam de modalidade autorizada (por exemplo, pela Loteria Federal) e auditoria independente. Veja também <Link className="underline" href="/perguntas-frequentes">as perguntas frequentes</Link>.</p>
          </div>
        </div>
      </section>
    </PublicPage>
  );
}
