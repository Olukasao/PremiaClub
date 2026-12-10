"use client";
import { useEffect, useState } from "react";
import { hasGpuWebGL } from "./Ticket3D";

/** Modelos .glb/.gltf opcionais (public/models/manifest.json): só caminhos simples dentro de /models. */
export function useModels() {
  const [models, setModels] = useState<Record<string, string>>({});
  const [credits, setCredits] = useState<Record<string, string>>({});
  useEffect(() => {
    fetch("/models/manifest.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      const files = (j?.files ?? {}) as Record<string, unknown>, cr = (j?.credits ?? {}) as Record<string, unknown>;
      const ok: Record<string, string> = {}, c: Record<string, string> = {};
      for (const [k, v] of Object.entries(files)) if (typeof v === "string" && /^[a-z0-9_-]+(\/[a-z0-9_-]+)?\.(glb|gltf)$/i.test(v)) ok[k] = `/models/${v}`;
      for (const [k, v] of Object.entries(cr)) if (ok[k] && typeof v === "string") c[k] = v.slice(0, 160);
      setModels(ok); setCredits(c);
    }).catch(() => {});
  }, []);
  return { models, credits };
}

/** 3D só com GPU de verdade (ou ?force3d); ?no3d força a versão estática. */
export function use3d() {
  const [mode, setMode] = useState<"pending" | "3d" | "static">("pending");
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    setMode(q.has("no3d") ? "static" : q.has("force3d") || hasGpuWebGL() ? "3d" : "static");
  }, []);
  return mode;
}
