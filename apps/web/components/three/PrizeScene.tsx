"use client";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { SHOWCASE, SHOWCASE_TRANSITION } from "../showcase-items";
import { TicketMesh } from "./TicketScene";

/* ==========================================================================
 * Vitrine de prêmios 3D — tudo procedural (geometria + texturas desenhadas em canvas),
 * sem modelos externos e sem logotipos de terceiros.
 * ========================================================================== */

const SUN = "#FFD23F", ROYAL = "#2341E0", NAVY = "#0D1A4A";

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutBack = (t: number) => { const c1 = 1.2, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };

function fam() { return typeof document !== "undefined" ? getComputedStyle(document.body).fontFamily : "system-ui, sans-serif"; }
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, f: string) => void) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d")!; draw(g, fam());
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function radialTex(inner: string, outer = "rgba(0,0,0,0)") {
  return canvasTex(256, 256, (g) => { const r = g.createRadialGradient(128, 128, 0, 128, 128, 128); r.addColorStop(0, inner); r.addColorStop(1, outer); g.fillStyle = r; g.fillRect(0, 0, 256, 256); });
}

/* ---------------- materiais compartilhados ---------------- */
function useMats() {
  return useMemo(() => ({
    ceramic: new THREE.MeshPhysicalMaterial({ color: "#F7F8FC", roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1 }),
    gloss: new THREE.MeshPhysicalMaterial({ color: "#0B0F1A", roughness: 0.2, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.06 }),
    matte: new THREE.MeshPhysicalMaterial({ color: "#121826", roughness: 0.55, metalness: 0.1 }),
    titanium: new THREE.MeshPhysicalMaterial({ color: "#C8C2B8", metalness: 1, roughness: 0.3, clearcoat: 0.4 }),
    gold: new THREE.MeshPhysicalMaterial({ color: "#F4C43C", metalness: 1, roughness: 0.18, clearcoat: 0.7, envMapIntensity: 1.4 }),
    royal: new THREE.MeshPhysicalMaterial({ color: ROYAL, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1 }),
    glow: new THREE.MeshStandardMaterial({ color: "#9CC2FF", emissive: "#4D8BFF", emissiveIntensity: 2.4 }),
    glass: new THREE.MeshPhysicalMaterial({ color: "#05070C", roughness: 0.04, metalness: 0.1, clearcoat: 1 }),
    paper: new THREE.MeshPhysicalMaterial({ color: "#FFFFFF", roughness: 0.7 }),
  }), []);
}
type Mats = ReturnType<typeof useMats>;

/* ---------------- console (silhueta de asas, sem logotipo) ---------------- */
function ConsoleModel({ m }: { m: Mats }) {
  const wing = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(0.23, -1.3); s.lineTo(0.23, 1.3); s.lineTo(0.5, 1.3);
    s.quadraticCurveTo(0.7, 1.3, 0.66, 1.06);
    s.bezierCurveTo(0.52, 0.55, 0.41, 0.25, 0.41, 0);
    s.bezierCurveTo(0.41, -0.25, 0.52, -0.55, 0.66, -1.06);
    s.quadraticCurveTo(0.7, -1.3, 0.5, -1.3); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 1.5, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 4, curveSegments: 28 });
    g.translate(0, 0, -0.75); return g;
  }, []);
  const core = useMemo(() => new RoundedBoxGeometry(0.46, 2.45, 1.42, 4, 0.05), []);
  return (
    <group>
      <mesh geometry={core} material={m.gloss} />
      <mesh geometry={wing} material={m.ceramic} />
      <mesh geometry={wing} material={m.ceramic} scale={[-1, 1, 1]} />
      {[-1, 1].map((sx) => <mesh key={sx} position={[sx * 0.235, 0, 0.77]} material={m.glow}><boxGeometry args={[0.018, 2.3, 0.018]} /></mesh>)}
      <mesh position={[0, 0.7, 0.715]} material={m.matte}><boxGeometry args={[0.2, 0.02, 0.01]} /></mesh>
      <mesh position={[0, -1.36, 0]} material={m.gloss}><cylinderGeometry args={[0.46, 0.5, 0.06, 48]} /></mesh>
    </group>
  );
}

/* ---------------- celular (sem logotipo; tela com o bilhete) ---------------- */
function PhoneModel({ m }: { m: Mats }) {
  const body = useMemo(() => new RoundedBoxGeometry(1.0, 2.06, 0.1, 6, 0.13), []);
  const screen = useMemo(() => {
    const t = canvasTex(520, 1080, (g, f) => {
      g.save(); g.beginPath(); g.roundRect(0, 0, 520, 1080, 64); g.clip();
      const bg = g.createLinearGradient(0, 0, 520, 1080); bg.addColorStop(0, "#2A49F0"); bg.addColorStop(0.55, "#1A2C9E"); bg.addColorStop(1, NAVY);
      g.fillStyle = bg; g.fillRect(0, 0, 520, 1080);
      const halo = g.createRadialGradient(400, 180, 0, 400, 180, 420); halo.addColorStop(0, "rgba(255,210,63,.35)"); halo.addColorStop(1, "rgba(255,210,63,0)");
      g.fillStyle = halo; g.fillRect(0, 0, 520, 1080);
      g.fillStyle = "#000"; g.beginPath(); g.roundRect(185, 30, 150, 42, 21); g.fill();
      g.fillStyle = "#fff"; g.font = `600 30px ${f}`; g.fillText("10:30", 50, 64);
      g.font = `300 150px ${f}`; g.textAlign = "center"; g.fillText("10:30", 260, 300);
      g.font = `500 28px ${f}`; g.fillStyle = "rgba(255,255,255,.8)"; g.fillText("terça-feira, 10 de dezembro", 260, 350);
      // cartão do bilhete
      g.textAlign = "left";
      g.fillStyle = "rgba(255,255,255,.14)"; g.beginPath(); g.roundRect(36, 640, 448, 300, 36); g.fill();
      g.fillStyle = SUN; g.beginPath(); g.arc(84, 694, 16, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#fff"; g.font = `600 28px ${f}`; g.fillText("PremiaClub", 112, 704);
      g.fillStyle = "rgba(255,255,255,.75)"; g.font = `400 26px ${f}`; g.fillText("Número da sorte", 64, 770);
      g.fillStyle = SUN; g.font = `700 92px ${f}`; g.fillText("047.829", 60, 865);
      g.fillStyle = "rgba(255,255,255,.85)"; g.font = `500 24px ${f}`; g.fillText("Fatura paga em dia  ✓", 64, 912);
      g.restore();
    });
    return new THREE.MeshPhysicalMaterial({ map: t, emissiveMap: t, emissive: "#ffffff", emissiveIntensity: 0.55, roughness: 0.06, clearcoat: 1, transparent: true });
  }, []);
  const plateau = useMemo(() => new RoundedBoxGeometry(0.44, 0.44, 0.035, 4, 0.08), []);
  return (
    <group>
      <mesh geometry={body} material={m.titanium} />
      <mesh position={[0, 0, 0.0505]} material={screen}><planeGeometry args={[0.93, 1.99]} /></mesh>
      <mesh position={[0, 0, -0.051]} rotation={[0, Math.PI, 0]}><planeGeometry args={[0.95, 2.0]} /><meshPhysicalMaterial color="#D9D3C9" roughness={0.55} clearcoat={0.6} /></mesh>
      <group position={[-0.23, 0.74, -0.07]}>
        <mesh geometry={plateau} material={m.titanium} />
        {[[-0.09, 0.09], [-0.09, -0.09], [0.1, 0]].map(([x, y], i) => (
          <group key={i} position={[x!, y!, -0.025]} rotation={[Math.PI / 2, 0, 0]}>
            <mesh material={m.glass}><cylinderGeometry args={[0.07, 0.07, 0.04, 32]} /></mesh>
            <mesh position={[0, -0.021, 0]} rotation={[Math.PI / 2, 0, 0]} material={m.titanium}><torusGeometry args={[0.072, 0.01, 10, 32]} /></mesh>
          </group>
        ))}
      </group>
      {[0.45, 0.2].map((y) => <mesh key={y} position={[0.505, y, 0]} material={m.titanium}><boxGeometry args={[0.02, 0.16, 0.04]} /></mesh>)}
    </group>
  );
}

/* ---------------- caneca Acessanet ---------------- */
function MugModel({ m }: { m: Mats }) {
  const body = useMemo(() => {
    const pts = [[0, -0.6], [0.48, -0.6], [0.52, -0.56], [0.55, 0.52], [0.565, 0.6], [0.53, 0.62], [0.5, 0.56], [0.47, -0.5], [0, -0.5]].map(([x, y]) => new THREE.Vector2(x!, y!));
    return new THREE.LatheGeometry(pts, 72);
  }, []);
  const label = useMemo(() => {
    const t = canvasTex(1024, 256, (g, f) => {
      g.clearRect(0, 0, 1024, 256);
      for (const cx of [512]) {
        g.textAlign = "center"; g.fillStyle = ROYAL; g.font = `700 52px ${f}`; g.fillText("acessanet", cx, 146);
        g.strokeStyle = SUN; g.lineWidth = 9; g.lineCap = "round";
        [18, 32, 46].forEach((r) => { g.beginPath(); g.arc(cx, 92, r, Math.PI * 1.25, Math.PI * 1.75); g.stroke(); });
        g.fillStyle = "rgba(13,26,74,.6)"; g.font = `500 20px ${f}`; g.fillText("internet fibra", cx, 184);
      }
    });
    return new THREE.MeshPhysicalMaterial({ map: t, emissiveMap: t, emissive: "#ffffff", emissiveIntensity: 0.35, transparent: true, roughness: 0.3, clearcoat: 1, depthWrite: false });
  }, []);
  return (
    <group rotation={[0.12, 0, 0]}>
      <mesh geometry={body} material={m.ceramic} />
      <mesh position={[0, 0.02, 0]} rotation={[0, Math.PI, 0]} material={label}><cylinderGeometry args={[0.557, 0.545, 0.62, 72, 1, true]} /></mesh>
      <mesh position={[0, 0.48, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.47, 48]} /><meshPhysicalMaterial color="#3A2215" roughness={0.12} clearcoat={1} /></mesh>
      <mesh position={[0.56, 0.02, 0]} rotation={[0, 0, -Math.PI / 2]} material={m.ceramic}><torusGeometry args={[0.27, 0.065, 20, 48, Math.PI]} /></mesh>
    </group>
  );
}

/* ---------------- roteador + "800" em metal ---------------- */
function stadium(cx: number, cy: number, w: number, h: number, path: THREE.Path) {
  const r = w / 2;
  path.moveTo(cx - r, cy - h / 2 + r); path.lineTo(cx - r, cy + h / 2 - r);
  path.absarc(cx, cy + h / 2 - r, r, Math.PI, 0, true); path.lineTo(cx + r, cy - h / 2 + r);
  path.absarc(cx, cy - h / 2 + r, r, 0, Math.PI, true);
  return path;
}
function ring(cx: number, cy: number, rx: number, ry: number, hx: number, hy: number) {
  const s = new THREE.Shape(); s.absellipse(cx, cy, rx, ry, 0, Math.PI * 2, false, 0);
  const h = new THREE.Path(); h.absellipse(cx, cy, hx, hy, 0, Math.PI * 2, true, 0); s.holes.push(h); return s;
}
const EXTRUDE = { depth: 0.16, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.02, bevelSegments: 3, curveSegments: 36 };
function RouterModel({ m }: { m: Mats }) {
  const zero = useMemo(() => { const s = stadium(0, 0, 0.5, 0.8, new THREE.Shape()) as THREE.Shape; s.holes.push(stadium(0, 0, 0.24, 0.52, new THREE.Path())); return new THREE.ExtrudeGeometry(s, EXTRUDE); }, []);
  const eightTop = useMemo(() => new THREE.ExtrudeGeometry(ring(0, 0.2, 0.2, 0.19, 0.085, 0.08), EXTRUDE), []);
  const eightBot = useMemo(() => new THREE.ExtrudeGeometry(ring(0, -0.17, 0.25, 0.22, 0.11, 0.1), EXTRUDE), []);
  const body = useMemo(() => new RoundedBoxGeometry(2.1, 0.3, 1.2, 4, 0.1), []);
  const antenna = useMemo(() => new RoundedBoxGeometry(0.12, 1.0, 0.05, 3, 0.025), []);
  const mega = useMemo(() => {
    const t = canvasTex(512, 128, (g, f) => { g.fillStyle = ROYAL; g.beginPath(); g.roundRect(0, 0, 512, 128, 34); g.fill(); g.fillStyle = SUN; g.font = `700 74px ${f}`; g.textAlign = "center"; g.fillText("MEGA", 256, 90); });
    return new THREE.MeshPhysicalMaterial({ map: t, emissiveMap: t, emissive: "#ffffff", emissiveIntensity: 0.6, transparent: true, roughness: 0.25, clearcoat: 1 });
  }, []);
  return (
    <group>
      <group position={[0, 0.55, 0]}>
        <group position={[-0.64, 0, 0]}><mesh geometry={eightBot} material={m.gold} /><mesh geometry={eightTop} material={m.gold} position={[0, 0, 0.003]} /></group>
        <mesh geometry={zero} material={m.gold} position={[0, 0, 0]} />
        <mesh geometry={zero} material={m.gold} position={[0.6, 0, 0]} />
        <mesh position={[0, -0.62, 0.1]} material={mega}><planeGeometry args={[0.96, 0.24]} /></mesh>
      </group>
      <group position={[0, -0.95, -0.2]}>
        <mesh geometry={body} material={m.gloss} />
        {[-0.75, 0, 0.75].map((x, i) => <mesh key={x} geometry={antenna} material={m.matte} position={[x, 0.62, -0.5]} rotation={[0, 0, (i - 1) * -0.18]} />)}
        {[-0.5, -0.3, -0.1, 0.1].map((x) => <mesh key={x} position={[x, 0, 0.605]} material={m.glow}><boxGeometry args={[0.1, 0.03, 0.01]} /></mesh>)}
      </group>
    </group>
  );
}

/* ---------------- fatura paga + medalha ---------------- */
function BillModel({ m, t }: { m: Mats; t: React.RefObject<number> }) {
  const slab = useMemo(() => new RoundedBoxGeometry(1.7, 2.3, 0.03, 2, 0.06), []);
  const face = useMemo(() => {
    const tex = canvasTex(680, 920, (g, f) => {
      g.imageSmoothingQuality = "high";
      g.fillStyle = "#fff"; g.beginPath(); g.roundRect(0, 0, 680, 920, 24); g.fill();
      g.fillStyle = ROYAL; g.beginPath(); g.roundRect(0, 0, 680, 150, [24, 24, 0, 0]); g.fill();
      g.fillStyle = "#fff"; g.font = `700 44px ${f}`; g.fillText("acessanet", 48, 88);
      g.fillStyle = "rgba(255,255,255,.8)"; g.font = `500 24px ${f}`; g.fillText("Fatura de internet", 48, 124);
      const rows: [string, string][] = [["Plano", "Fibra 800 Mega"], ["Referência", "dezembro"], ["Vencimento", "10/12"], ["Situação", "Paga em dia"]];
      rows.forEach(([k, v], i) => { const y = 230 + i * 78; g.fillStyle = "#6B7799"; g.font = `500 24px ${f}`; g.fillText(k, 48, y); g.fillStyle = NAVY; g.font = `600 30px ${f}`; g.fillText(v, 280, y); g.fillStyle = "rgba(35,65,224,.12)"; g.fillRect(48, y + 26, 584, 2); });
      g.save(); g.translate(430, 640); g.rotate(-0.16);
      g.strokeStyle = "#0E7C55"; g.lineWidth = 8; g.beginPath(); g.roundRect(-150, -58, 300, 116, 18); g.stroke();
      g.fillStyle = "#0E7C55"; g.font = `800 76px ${f}`; g.textAlign = "center"; g.fillText("PAGA", 0, 27); g.restore();
      g.fillStyle = SUN; g.beginPath(); g.roundRect(48, 790, 400, 76, 38); g.fill();
      g.fillStyle = NAVY; g.font = `700 30px ${f}`; g.fillText("+1 número da sorte", 78, 838);
    });
    return new THREE.MeshPhysicalMaterial({ map: tex, emissiveMap: tex, emissive: "#ffffff", emissiveIntensity: 0.8, roughness: 0.6 });
  }, []);
  const check = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-0.17, 0.01); s.lineTo(-0.05, -0.12); s.lineTo(0.18, 0.13); s.lineTo(0.13, 0.18); s.lineTo(-0.05, -0.02); s.lineTo(-0.12, 0.06); s.closePath();
    return new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2 });
  }, []);
  const medal = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!medal.current) return;
    const k = easeOutBack(clamp01(((t.current ?? 0) - 0.55) / 0.7));
    medal.current.scale.setScalar(Math.max(0.0001, k));
    medal.current.rotation.z = (1 - k) * -1.4;
  });
  return (
    <group>
      <mesh geometry={slab} material={m.paper} />
      <mesh position={[0, 0, 0.017]} material={face}><planeGeometry args={[1.66, 2.26]} /></mesh>
      <group ref={medal} position={[0.72, 0.92, 0.2]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} material={m.gold}><cylinderGeometry args={[0.33, 0.33, 0.08, 48]} /></mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.002]} material={m.royal}><cylinderGeometry args={[0.27, 0.27, 0.085, 48]} /></mesh>
        <mesh geometry={check} position={[0, 0, 0.04]} material={m.gold} />
      </group>
    </group>
  );
}

/* ---------------- modelos .glb opcionais (public/models) ----------------
 * Se houver um arquivo para o item, ele substitui a versão procedural.
 * O modelo é centralizado e escalado para caber no palco; se falhar ao carregar, fica a versão procedural.
 */
const FIT: Record<string, number> = { ticket: 3.4, console: 2.1, phone: 1.65, mug: 1.25, router: 2.3, bill: 2.3 };
function useGlb(url: string | undefined, fit: number) {
  const [obj, setObj] = useState<THREE.Object3D | null>(null);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    new GLTFLoader().load(url, (g) => {
      if (!alive) return;
      const root = g.scene;
      const box = new THREE.Box3().setFromObject(root);
      const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
      const k = fit / Math.max(size.x, size.y, size.z, 1e-6);
      root.position.sub(center.multiplyScalar(k)); root.scale.setScalar(k);
      root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m && "envMapIntensity" in m) m.envMapIntensity = 1.15; });
      const wrap = new THREE.Group(); wrap.add(root); setObj(wrap);
    }, undefined, () => { /* sem o arquivo ou formato não suportado: segue o procedural */ });
    return () => { alive = false; };
  }, [url, fit]);
  return obj;
}
function Item({ k, m, local, url }: { k: string; m: Mats; local: React.RefObject<number>; url?: string }) {
  const glb = useGlb(url, FIT[k] ?? 2.4);
  if (glb) return <primitive object={glb} />;
  if (k === "ticket") return <TicketMesh number="047.829" />;
  if (k === "console") return <ConsoleModel m={m} />;
  if (k === "phone") return <PhoneModel m={m} />;
  if (k === "mug") return <MugModel m={m} />;
  if (k === "router") return <RouterModel m={m} />;
  return <BillModel m={m} t={local} />;
}

/* ---------------- palco: transição entre itens ---------------- */
const BASE: Record<string, number> = { ticket: 0.82, console: 0.92, phone: 1.05, mug: 1.3, router: 0.95, bill: 0.85 };
const SWAY: Record<string, number> = { ticket: 0.5, console: 0.7, phone: 0.75, mug: 0.45, router: 0.45, bill: 0.32 };

/* ---------------- palco: roda da sorte ----------------
 * Os 6 prêmios ficam numa roda deitada. Na troca, a roda gira até o próximo prêmio parar na frente,
 * com arrancada rápida e parada lenta (como uma roleta). O da frente cresce e recebe a luz; os de trás
 * recuam no escuro (neblina da cena). Sem quique e sem anel de luz.
 */
// roda achatada: funda (Z) e estreita (X), para os vizinhos ficarem atrás do prêmio e não invadirem o texto
const WHEEL_RX = 1.5, WHEEL_RZ = 3.1;
const STEP = (Math.PI * 2) / SHOWCASE.length;
// arrancada rápida, parada longa e suave (quártica de saída sobre um leve ease-in no começo)
const spinEase = (t: number) => { const a = clamp01(t); const k = a < 0.12 ? (a / 0.12) ** 2 * 0.12 : a; return 1 - Math.pow(1 - k, 4); };

function Stage({ index, reduced, pointer, models }: { index: number; reduced: boolean; pointer: React.RefObject<{ x: number; y: number }>; models: Record<string, string> }) {
  const m = useMats();
  const wheel = useRef<THREE.Group>(null);
  const groups = useRef<(THREE.Group | null)[]>([]);
  const st = useRef({ from: -index * STEP, to: -index * STEP, t0: -1, cur: index });
  const local = useRef(2); // a medalha da fatura lê este valor (entrada do item da frente)
  const lastFront = useRef(index);
  const frontT0 = useRef(0);
  const halo = useMemo(() => new THREE.MeshBasicMaterial({ map: radialTex("rgba(255,226,140,.8)"), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.5 }), []);
  const floor = useMemo(() => new THREE.MeshBasicMaterial({ map: radialTex("rgba(255,255,255,.6)"), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.32 }), []);

  useEffect(() => {
    const c = st.current;
    if (index === c.cur) return;
    const now = (wheel.current?.userData.rot as number | undefined) ?? c.to;
    // sempre gira no mesmo sentido (para a frente), mesmo quando volta para o primeiro
    let target = -index * STEP;
    while (target > now - 1e-3) target -= Math.PI * 2;
    while (target < now - Math.PI * 2 + 1e-3) target += Math.PI * 2;
    st.current = { from: now, to: target, t0: -1, cur: index };
  }, [index]);

  useFrame((s) => {
    const now = s.clock.elapsedTime;
    const c = st.current;
    if (c.t0 < 0) c.t0 = now;
    const T = SHOWCASE_TRANSITION / 1000;
    const p = reduced ? 1 : clamp01((now - c.t0) / T);
    const rot = lerp(c.from, c.to, reduced ? 1 : spinEase(p));
    if (wheel.current) wheel.current.userData.rot = rot;
    const px = pointer.current?.x ?? 0, py = pointer.current?.y ?? 0;
    // quem está na frente agora (para o brilho e a medalha)
    let front = 0, best = -2;
    SHOWCASE.forEach((it, i) => {
      const g = groups.current[i]; if (!g) return;
      const ang = i * STEP + rot; // ângulo do item em relação à frente
      const facing = Math.cos(ang); // 1 = frente, -1 = atrás
      if (facing > best) { best = facing; front = i; }
      const near = Math.pow(Math.max(0, facing), 3);
      const base = BASE[it.key] ?? 1;
      g.scale.setScalar(base * (0.42 + 0.58 * near));
      const holder = g.parent; if (holder) holder.position.set(Math.sin(ang) * WHEEL_RX, 0, Math.cos(ang) * WHEEL_RZ);
      // cada item olha para a câmera; o da frente balança devagar e acompanha o mouse
      const idle = reduced ? 0 : Math.sin(now * 0.45 + i) * (SWAY[it.key] ?? 0.5) * near;
      g.rotation.y = idle + px * 0.18 * near;
      g.rotation.x = py * -0.08 * near;
      g.position.y = (reduced ? 0 : Math.sin(now * 0.9 + i * 1.3) * 0.05) - (1 - near) * 0.35;
      g.visible = facing > -0.55; // os de trás de tudo nem desenha (economiza e não aparece pela neblina)
    });
    if (front !== lastFront.current) { lastFront.current = front; frontT0.current = now; }
    local.current = reduced ? 2 : (now - frontT0.current) / 0.9;
    halo.opacity = 0.32 + 0.22 * clamp01(best);
  });

  return (
    <>
      <mesh position={[0, 0.1, -1.4]} material={halo}><planeGeometry args={[6.5, 6.5]} /></mesh>
      <mesh position={[0, -1.6, -0.6]} rotation={[-Math.PI / 2.1, 0, 0]} material={floor}><planeGeometry args={[4.2, 2]} /></mesh>
      <group position={[0, 0, -WHEEL_RZ]}>
        <group ref={wheel}>
          {SHOWCASE.map((it, i) => (
            <group key={it.key}>
              <group ref={(el) => { groups.current[i] = el; }}>
                <Item k={it.key} m={m} local={local} url={models[it.key]} />
              </group>
            </group>
          ))}
        </group>
      </group>
    </>
  );
}

/**
 * Câmera da vitrine, no estilo do globo da home da AcessaNet: entra de cima com um zoom suave
 * (2,4 s, easeOutQuart), depois flutua devagar e acompanha o mouse com atraso.
 */
function Rig({ reduced, pointer, root }: { reduced: boolean; pointer: React.RefObject<{ x: number; y: number }>; root: React.RefObject<THREE.Group | null> }) {
  const st = useRef({ intro: reduced ? 1 : 0, x: 0, y: 0 });
  useFrame((s, dt) => {
    const c = st.current, t = s.clock.elapsedTime;
    c.intro = Math.min(1, c.intro + Math.min(dt, 0.05) / 2.4);
    const k = 1 - Math.pow(1 - c.intro, 4);
    const tx = reduced ? 0 : pointer.current?.x ?? 0, ty = reduced ? 0 : pointer.current?.y ?? 0;
    c.x += (tx - c.x) * 0.04; c.y += (ty - c.y) * 0.04;
    const drift = reduced ? 0 : 1;
    s.camera.position.set(
      Math.sin(t * 0.1) * 0.22 * drift + c.x * 0.45,
      0.15 + Math.cos(t * 0.08) * 0.12 * drift - c.y * 0.3 + (1 - k) * 1.6,
      lerp(7.6, 4.9, k),
    );
    s.camera.lookAt(0, -0.05, 0);
    if (root.current) root.current.scale.setScalar(1.1 * (0.82 + 0.18 * k)); // vitrine grande, como o globo da AcessaNet
  });
  return null;
}

function Sparkles({ count, reduced, index }: { count: number; reduced: boolean; index: number }) {
  const pts = useRef<THREE.Points>(null);
  const kick = useRef(0);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry(); const p = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) { const a = Math.random() * Math.PI * 2, r = 0.7 + Math.random() * 2.3; p[i * 3] = Math.cos(a) * r; p[i * 3 + 1] = (Math.random() - 0.5) * 4; p[i * 3 + 2] = Math.sin(a) * r * 0.6 - 0.4; }
    g.setAttribute("position", new THREE.BufferAttribute(p, 3)); return g;
  }, [count]);
  const mat = useMemo(() => new THREE.PointsMaterial({ color: SUN, size: 0.03, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }), []);
  useEffect(() => { kick.current = 1; }, [index]);
  useFrame((_, dt) => {
    if (!pts.current || reduced) return;
    kick.current = Math.max(0, kick.current - dt * 0.9);
    pts.current.rotation.y += dt * (0.05 + kick.current * 0.8);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < count; i++) { let y = pos.getY(i) + dt * (0.12 + kick.current * 1.2) * (0.4 + (i % 5) / 5); if (y > 2) y = -2; pos.setY(i, y); }
    pos.needsUpdate = true;
    mat.size = 0.03 + kick.current * 0.025;
  });
  return <points ref={pts} geometry={geo} material={mat} />;
}

function Lights() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    return () => { env.dispose(); pmrem.dispose(); scene.environment = null; };
  }, [gl, scene]);
  return (
    <>
      <ambientLight intensity={0.2} />
      <directionalLight position={[3, 4, 5]} intensity={1.25} color="#FFF4DC" />
      <pointLight position={[-4, 1, 2]} color="#8FB0FF" intensity={9} distance={14} />
      <pointLight position={[3.5, -2, 3]} color={SUN} intensity={5} distance={12} />
    </>
  );
}

export default function PrizeScene({ index, models }: { index: number; models: Record<string, string> }) {
  const wrap = useRef<HTMLDivElement>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const root = useRef<THREE.Group>(null);
  const [visible, setVisible] = useState(true);
  const [reduced, setReduced] = useState(false);
  const low = useMemo(() => typeof navigator !== "undefined" && ((navigator.hardwareConcurrency ?? 8) <= 4 || matchMedia("(max-width: 760px)").matches), []);
  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)"); setReduced(mq.matches);
    const onMq = () => setReduced(mq.matches); mq.addEventListener("change", onMq);
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { rootMargin: "100px" });
    if (wrap.current) io.observe(wrap.current);
    const onMove = (e: PointerEvent) => { pointer.current = { x: (e.clientX / window.innerWidth) * 2 - 1, y: (e.clientY / window.innerHeight) * 2 - 1 }; };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => { io.disconnect(); mq.removeEventListener("change", onMq); window.removeEventListener("pointermove", onMove); };
  }, []);
  return (
    <div ref={wrap} className="h-full w-full" aria-hidden="true">
      <Canvas
        frameloop={!visible ? "never" : "always"}
        dpr={low ? [1, 1.25] : [1, 1.75]}
        camera={{ position: [0, 1.6, 8.2], fov: 34 }}
        gl={{ antialias: !low, alpha: true, powerPreference: "high-performance", toneMapping: THREE.ACESFilmicToneMapping, outputColorSpace: THREE.SRGBColorSpace, toneMappingExposure: 0.9 }}
      >
        <Lights />
        <fog attach="fog" args={["#14237A", 6.2, 13]} />
        <Rig reduced={reduced} pointer={pointer} root={root} />
        <group ref={root}>
          <Stage index={index} reduced={reduced} pointer={pointer} models={models} />
          <Sparkles count={low ? 90 : 220} reduced={reduced} index={index} />
        </group>
      </Canvas>
    </div>
  );
}

/* ---------------- vitrine de um prêmio só (página Prêmios) ----------------
 * Gira devagar sozinho; arrastar com o mouse ou o dedo gira na mão; setas do teclado também.
 */
function Turntable({ k, url, spin, reduced }: { k: string; url?: string; spin: React.RefObject<{ target: number; dragging: boolean }>; reduced: boolean }) {
  const m = useMats();
  const g = useRef<THREE.Group>(null);
  const local = useRef(2);
  useFrame((s, dt) => {
    const sp = spin.current; if (!g.current || !sp) return;
    if (!sp.dragging && !reduced) sp.target += dt * 0.35;
    g.current.rotation.y += (sp.target - g.current.rotation.y) * Math.min(1, dt * 6);
    g.current.position.y = reduced ? 0 : Math.sin(s.clock.elapsedTime * 0.9) * 0.05;
  });
  return <group ref={g} scale={(BASE[k] ?? 1) * 1.05}><Item k={k} m={m} local={local} url={url} /></group>;
}

export function PrizeViewer({ itemKey, url, label }: { itemKey: string; url?: string; label: string }) {
  const spin = useRef({ target: 0, dragging: false });
  const last = useRef<number | null>(null);
  const [reduced, setReduced] = useState(false);
  useEffect(() => { setReduced(matchMedia("(prefers-reduced-motion: reduce)").matches); }, []);
  return (
    <div
      className="prize-viewer" role="img" aria-label={`${label} em 3D. Arraste ou use as setas para girar.`} tabIndex={0}
      onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); spin.current.dragging = true; last.current = e.clientX; }}
      onPointerMove={(e) => { if (last.current == null) return; spin.current.target += (e.clientX - last.current) * 0.012; last.current = e.clientX; }}
      onPointerUp={() => { spin.current.dragging = false; last.current = null; }}
      onPointerCancel={() => { spin.current.dragging = false; last.current = null; }}
      onKeyDown={(e) => { if (e.key === "ArrowLeft") spin.current.target -= 0.4; if (e.key === "ArrowRight") spin.current.target += 0.4; }}
    >
      <Canvas dpr={[1, 1.5]} camera={{ position: [0, 0.3, 5.2], fov: 34 }} gl={{ antialias: true, alpha: true, toneMapping: THREE.ACESFilmicToneMapping, outputColorSpace: THREE.SRGBColorSpace, toneMappingExposure: 0.9 }}>
        <Lights />
        <Turntable k={itemKey} url={url} spin={spin} reduced={reduced} />
      </Canvas>
    </div>
  );
}
