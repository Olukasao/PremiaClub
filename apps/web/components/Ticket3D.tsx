"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { StaticTicket } from "./StaticTicket";
import type { TicketCanvasProps } from "./three/TicketScene";

const TicketCanvas = dynamic(() => import("./three/TicketScene"), { ssr: false, loading: () => null });

function hasWebGL() {
  try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; }
}

/** Carrega o 3D só no cliente, depois do conteúdo principal. Sem WebGL (ou ?no3d) → composição estática. */
export default function Ticket3D(props: TicketCanvasProps) {
  const [mode, setMode] = useState<"pending" | "3d" | "static">("pending");
  useEffect(() => {
    const forced = new URLSearchParams(location.search).has("no3d");
    const go = () => setMode(!forced && hasWebGL() ? "3d" : "static");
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
