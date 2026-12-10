"use client";
import { useEffect, useRef, useState } from "react";

/*
 * "Como funciona" contado pela rolagem: a seção fica presa na tela enquanto a pessoa rola, e um único
 * cartão muda de estado — fatura paga → número emitido → sorteio. É o único momento de movimento
 * ligado à rolagem na home. Telas pequenas e quem pede menos movimento veem os três passos em lista.
 */

const STEPS = [
  { t: "Pague a fatura até o vencimento", d: "Pagou no dia ou antes, conta. Vale o horário de Brasília: um pagamento às 23h30 do vencimento ainda entra." },
  { t: "Seu número da sorte aparece na carteira", d: "O sistema emite o número sozinho, com código de verificação. Você não precisa se cadastrar de novo nem fazer nada." },
  { t: "No dia do sorteio, ninguém escolhe", d: "A lista de números é travada antes e o sorteio usa um gerador que ninguém controla. O resultado fica registrado para qualquer pessoa conferir." },
] as const;

const FINAL = "047829";

function useRolling(active: boolean) {
  const [digits, setDigits] = useState("······");
  useEffect(() => {
    if (!active) { setDigits("······"); return; }
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setDigits(FINAL); return; }
    let raf = 0; const t0 = performance.now();
    const loop = (now: number) => {
      const p = (now - t0) / 1100;
      // cada dígito para em sequência, da esquerda para a direita
      setDigits(FINAL.split("").map((d, i) => (p > 0.25 + i * 0.12 ? d : String(Math.floor(Math.random() * 10)))).join(""));
      if (p < 1) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active]);
  return `${digits.slice(0, 3)}.${digits.slice(3)}`;
}

export default function HowStory() {
  const ref = useRef<HTMLElement>(null);
  const [step, setStep] = useState(0);
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    const mq = matchMedia("(min-width: 1024px) and (prefers-reduced-motion: no-preference)");
    const set = () => setPinned(mq.matches); set(); mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, []);
  useEffect(() => {
    if (!pinned) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = ref.current; if (!el) return;
        const r = el.getBoundingClientRect();
        const total = r.height - window.innerHeight;
        const p = Math.min(1, Math.max(0, -r.top / Math.max(1, total)));
        el.style.setProperty("--story-p", p.toFixed(4));
        setStep(Math.min(STEPS.length - 1, Math.floor(p * STEPS.length * 0.999)));
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); };
  }, [pinned]);
  const number = useRolling(!pinned || step >= 1);

  return (
    <section id="como-funciona" ref={ref} className={`story ${pinned ? "is-pinned" : ""}`} data-step={step} aria-labelledby="how-title">
      <div className="story-pin">
        <div className="wrap story-grid">
          <div className="story-copy">
            <h2 id="how-title" className="h2">Três passos. Nenhuma letra miúda.</h2>
            <ol className="story-steps">
              {STEPS.map((s, i) => (
                <li key={s.t} aria-current={pinned && i === step ? "step" : undefined} data-done={pinned && i < step ? "1" : undefined}>
                  <span className="story-n tabular" aria-hidden="true">{i + 1}</span>
                  <div><h3 className="h3">{s.t}</h3><p className="body mt-2">{s.d}</p></div>
                </li>
              ))}
            </ol>
          </div>

          <div className="story-stage" aria-hidden="true">
            <div className="story-glow" />
            {/* 1. fatura paga */}
            <div className="story-card story-bill" data-layer="0">
              <div className="story-bill-head"><span>Fatura de dezembro</span><span className="story-chip">Internet 500 Mega</span></div>
              <p className="story-bill-value tabular">R$ 99,90</p>
              <dl className="story-bill-rows">
                <div><dt>Vencimento</dt><dd>10/12</dd></div>
                <div><dt>Pago em</dt><dd>08/12, 14:32</dd></div>
              </dl>
              <span className="story-stamp">Paga em dia</span>
            </div>
            {/* 2. bilhete emitido */}
            <div className="story-card story-ticket" data-layer="1">
              <div className="story-ticket-main">
                <span className="story-ticket-brand">Número da sorte</span>
                <span className="story-ticket-num tabular">{number}</span>
                <span className="story-ticket-meta">Conexão Premiada, código K7Q2-M9XA</span>
              </div>
              <div className="story-ticket-stub"><span>Válido</span></div>
            </div>
            {/* 3. sorteio */}
            <div className="story-card story-draw" data-layer="2">
              <div className="story-draw-head"><span>Sorteio de 30/12</span><span className="story-chip">Lista travada às 23:59</span></div>
              <ul className="story-draw-list tabular">
                {["031.552", "039.017", "047.829", "052.640", "058.193"].map((n) => <li key={n} data-me={n === "047.829" ? "1" : undefined}>{n}{n === "047.829" ? <em>seu número</em> : null}</li>)}
              </ul>
              <p className="story-draw-foot">12.408 números na lista. O resultado foi registrado antes de aparecer aqui.</p>
            </div>
          </div>
        </div>
        {pinned && <div className="story-rail" aria-hidden="true"><span /></div>}
      </div>
    </section>
  );
}
