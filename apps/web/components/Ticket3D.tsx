"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { StaticTicket } from "./StaticTicket";
import type { TicketCanvasProps } from "./three/TicketScene";

const TicketCanvas = dynamic(() => import("./three/TicketScene"), { ssr: false, loading: () => null });

/** WebGL com GPU de verdade. Renderização por software (SwiftShader, llvmpipe) trava a página: nesse caso, bilhete estático. */
export function hasGpuWebGL() {
  try {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl2") || c.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return false;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return !/swiftshader|llvmpipe|software|basic render/i.test(renderer);
  } catch { return false; }
}

/** Carrega o 3D só no cliente, depois do conteúdo principal. Sem WebGL (ou ?no3d) → composição estática. */
export default function Ticket3D(props: TicketCanvasProps) {
  const [mode, setMode] = useState<"pending" | "3d" | "static">("pending");
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    // ?no3d força o estático; ?force3d força o 3D mesmo sem GPU (só para testes visuais locais).
    const go = () => setMode(q.has("no3d") ? "static" : q.has("force3d") || hasGpuWebGL() ? "3d" : "static");
    const id = "requestIdleCallback" in window ? (window as any).requestIdleCallback(go, { timeout: 600 }) : setTimeout(go, 200);
    return () => { if ("cancelIdleCallback" in window) (window as any).cancelIdleCallback(id); else clearTimeout(id); };
  }, []);
  return (
    <div className="relative h-full w-full">
      {mode !== "3d" && <div className="absolute inset-0 grid place-items-center"><StaticTicket number={props.number} /></div>}
      {mode === "3d" && <TicketCanvas {...props} />}
    </div>
  );
}
