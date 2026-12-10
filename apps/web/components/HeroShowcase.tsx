"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { StaticTicket } from "./StaticTicket";
import { hasGpuWebGL } from "./Ticket3D";
import { SHOWCASE, SHOWCASE_HOLD } from "./showcase-items";

const PrizeScene = dynamic(() => import("./three/PrizeScene"), { ssr: false, loading: () => null });

/**
 * Vitrine do topo: prêmios em 3D que se alternam. Sem GPU (ou ?no3d) → bilhete estático, sem legenda rotativa.
 * Para quem prefere menos movimento, não troca sozinho; os pontos e o botão de pausa ficam sempre disponíveis.
 */
export default function HeroShowcase() {
  const [mode, setMode] = useState<"pending" | "3d" | "static">("pending");
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [models, setModels] = useState<Record<string, string>>({});
  const [credits, setCredits] = useState<Record<string, string>>({});
  // Modelos .glb/.gltf opcionais (public/models/manifest.json). Só caminhos simples dentro de /models.
  useEffect(() => {
    fetch("/models/manifest.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      const files = (j?.files ?? {}) as Record<string, unknown>, cr = (j?.credits ?? {}) as Record<string, unknown>;
      const ok: Record<string, string> = {}, c: Record<string, string> = {};
      for (const [k, v] of Object.entries(files)) if (typeof v === "string" && /^[a-z0-9_-]+(\/[a-z0-9_-]+)?\.(glb|gltf)$/i.test(v)) ok[k] = `/models/${v}`;
      for (const [k, v] of Object.entries(cr)) if (ok[k] && typeof v === "string") c[k] = v.slice(0, 160);
      setModels(ok); setCredits(c);
    }).catch(() => {});
  }, []);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    setReduced(matchMedia("(prefers-reduced-motion: reduce)").matches);
    const go = () => setMode(q.has("no3d") ? "static" : q.has("force3d") || hasGpuWebGL() ? "3d" : "static");
    const id = "requestIdleCallback" in window ? (window as any).requestIdleCallback(go, { timeout: 600 }) : setTimeout(go, 200);
    return () => { if ("cancelIdleCallback" in window) (window as any).cancelIdleCallback(id); else clearTimeout(id); };
  }, []);
  const auto = mode === "3d" && !paused && !reduced;
  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(() => { if (document.visibilityState === "visible") setI((n) => (n + 1) % SHOWCASE.length); else setI((n) => n); }, SHOWCASE_HOLD);
    return () => clearTimeout(t);
  }, [auto, i]);
  const item = SHOWCASE[i]!;
  return (
    <div className="showcase-3d">
      <div className="showcase-stage">
        {mode === "static" && <div className="absolute inset-0 grid place-items-center"><StaticTicket number="047.829" /></div>}
        {mode === "3d" && <PrizeScene index={i} models={models} />}
      </div>
      {mode === "3d" && (
        <div className="showcase-caption">
          <div key={item.key} className="showcase-text" aria-live={paused ? "polite" : "off"}>
            <p className="showcase-name">{item.title}</p>
            <p className="showcase-note">{item.note}</p>
          </div>
          <div className="showcase-controls">
            <div className="showcase-dots" role="group" aria-label="Escolher prêmio">
              {SHOWCASE.map((s, n) => (
                <button key={s.key} type="button" aria-label={`Mostrar ${s.title}`} aria-current={n === i ? "true" : undefined}
                  onClick={() => { setI(n); setPaused(true); }}>
                  <span style={n === i && auto ? { animationDuration: `${SHOWCASE_HOLD}ms` } : undefined} data-run={n === i && auto ? "1" : undefined} />
                </button>
              ))}
            </div>
            <button type="button" className="showcase-pause" onClick={() => setPaused((v) => !v)} aria-label={paused ? "Continuar a troca de prêmios" : "Pausar a troca de prêmios"}>
              {paused
                ? <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.5v9l7.5-4.5z" fill="currentColor" /></svg>
                : <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 1.5h2.5v9H2.5zM7 1.5h2.5v9H7z" fill="currentColor" /></svg>}
            </button>
          </div>
        </div>
      )}
      {mode === "3d" && <p className="showcase-disclaimer">Exemplos de prêmios. Os de cada campanha estão no regulamento dela.{credits[item.key] ? ` ${credits[item.key]}` : ""}</p>}
    </div>
  );
}
