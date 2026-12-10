"use client";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/* ============================================================
 * Bilhete digital 3D — geometria procedural, sem assets externos.
 * ============================================================ */

const W = 3.4, H = 1.9, R = 0.22, NOTCH = 0.17, DEPTH = 0.07;

function ticketShape() {
  const s = new THREE.Shape();
  const x0 = -W / 2, x1 = W / 2, y0 = -H / 2, y1 = H / 2;
  s.moveTo(x0 + R, y0);
  s.lineTo(x1 - R, y0); s.quadraticCurveTo(x1, y0, x1, y0 + R);
  s.lineTo(x1, -NOTCH); s.absarc(x1, 0, NOTCH, -Math.PI / 2, Math.PI / 2, true); // recorte do canhoto
  s.lineTo(x1, y1 - R); s.quadraticCurveTo(x1, y1, x1 - R, y1);
  s.lineTo(x0 + R, y1); s.quadraticCurveTo(x0, y1, x0, y1 - R);
  s.lineTo(x0, NOTCH); s.absarc(x0, 0, NOTCH, Math.PI / 2, -Math.PI / 2, true);
  s.lineTo(x0, y0 + R); s.quadraticCurveTo(x0, y0, x0 + R, y0);
  return s;
}

/** Textura de metal escovado (riscos horizontais) para rugosidade. */
function brushedTexture(size = 512) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  const g = c.getContext("2d")!;
  g.fillStyle = "#8a8a8a"; g.fillRect(0, 0, size, size);
  for (let i = 0; i < 2600; i++) {
    const y = Math.random() * size, v = 110 + Math.random() * 60;
    g.strokeStyle = `rgba(${v},${v},${v},${0.08 + Math.random() * 0.18})`;
    g.lineWidth = Math.random() * 1.2;
    g.beginPath(); g.moveTo(0, y); g.lineTo(size, y + (Math.random() - 0.5) * 2); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 1);
  return t;
}

/** Face gravada: logo, número em relevo e picote do canhoto. Usada como map + bumpMap. */
function faceCanvas(number: string, back = false) {
  // next/font renomeia a família: usa a família real aplicada ao body para o canvas sair em Geist.
  const fam = typeof document !== "undefined" ? getComputedStyle(document.body).fontFamily : "system-ui, sans-serif";
  const cw = 1360, ch = 760;
  const c = document.createElement("canvas"); c.width = cw; c.height = ch;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, cw, ch);
  const gold = g.createLinearGradient(0, 0, cw, ch);
  gold.addColorStop(0, "#F6DE9B"); gold.addColorStop(0.5, "#E9C46A"); gold.addColorStop(1, "#B8943F");
  const stubX = cw * 0.74;
  // picote
  g.fillStyle = "rgba(233,196,106,.55)";
  for (let y = 70; y < ch - 60; y += 26) { g.beginPath(); g.arc(stubX, y, 4.5, 0, Math.PI * 2); g.fill(); }
  // moldura fina
  g.strokeStyle = "rgba(233,196,106,.35)"; g.lineWidth = 3;
  g.beginPath(); g.roundRect(46, 46, cw - 92, ch - 92, 34); g.stroke();
  g.fillStyle = gold;
  if (!back) {
    // marca
    g.font = `600 46px ${fam}`;
    g.fillText("PremiaClub", 100, 140);
    g.beginPath(); g.arc(82, 125, 9, 0, Math.PI * 2); g.fill();
    g.font = `400 30px ${fam}`; g.fillStyle = "rgba(245,247,250,.62)";
    g.fillText("Bilhete digital", 100, 186);
    // número em relevo
    g.shadowColor = "rgba(0,0,0,.45)"; g.shadowOffsetY = 6; g.shadowBlur = 10;
    g.fillStyle = gold; g.font = `650 196px ${fam}`;
    g.fillText(number, 92, 470);
    g.shadowColor = "transparent";
    g.font = `400 30px ${fam}`; g.fillStyle = "rgba(245,247,250,.55)";
    g.fillText("Número da sorte", 100, 540);
    g.fillText("Sandbox · sem validade comercial", 100, ch - 92);
    // canhoto
    g.save(); g.translate(stubX + 120, ch / 2); g.rotate(-Math.PI / 2);
    g.textAlign = "center"; g.fillStyle = gold; g.font = `600 40px ${fam}`; g.fillText(number, 0, 14);
    g.restore();
  } else {
    g.font = `600 64px ${fam}`; g.fillText("PremiaClub", 100, 200);
    g.font = `400 30px ${fam}`; g.fillStyle = "rgba(245,247,250,.55)";
    ["Grandes possibilidades começam", "com uma oportunidade."].forEach((l, i) => g.fillText(l, 100, 270 + i * 42));
    // padrão guilhoché simples
    g.strokeStyle = "rgba(233,196,106,.22)"; g.lineWidth = 1.4;
    for (let k = 0; k < 18; k++) { g.beginPath(); for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.02) { const r = 120 + 18 * Math.sin(6 * a + k * 0.35); const x = 640 + Math.cos(a) * (r + k * 3); const y = 520 + Math.sin(a) * (r * 0.42 + k * 1.4); a === 0 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke(); }
  }
  return c;
}

/** Só a peça do bilhete (sem animação): usada aqui e na vitrine de prêmios. */
export function TicketMesh({ number }: { number: string }) {
  const shape = useMemo(ticketShape, []);
  const geo = useMemo(() => {
    const g = new THREE.ExtrudeGeometry(shape, { depth: DEPTH, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.022, bevelSegments: 4, curveSegments: 28 });
    g.center(); return g;
  }, [shape]);
  const brushed = useMemo(brushedTexture, []);
  const body = useMemo(() => new THREE.MeshPhysicalMaterial({ color: "#B9C0CC", metalness: 1, roughness: 0.34, roughnessMap: brushed, clearcoat: 0.35, clearcoatRoughness: 0.25, envMapIntensity: 1.1 }), [brushed]);
  const rim = useMemo(() => new THREE.MeshPhysicalMaterial({ color: "#E9C46A", metalness: 1, roughness: 0.22, clearcoat: 0.6, envMapIntensity: 1.4 }), []);
  const front = useMemo(() => {
    const c = faceCanvas(number);
    const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshPhysicalMaterial({ map: t, bumpMap: t, bumpScale: 2.2, transparent: true, metalness: 0.85, roughness: 0.28, envMapIntensity: 1.2, depthWrite: false });
  }, [number]);
  const back = useMemo(() => {
    const t = new THREE.CanvasTexture(faceCanvas(number, true)); t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshPhysicalMaterial({ map: t, bumpMap: t, bumpScale: 1.4, transparent: true, metalness: 0.85, roughness: 0.3, depthWrite: false });
  }, [number]);
  useEffect(() => () => { geo.dispose(); body.dispose(); rim.dispose(); (front.map as THREE.Texture)?.dispose(); front.dispose(); (back.map as THREE.Texture)?.dispose(); back.dispose(); brushed.dispose(); }, [geo, body, rim, front, back, brushed]);
  const fz = DEPTH / 2 + 0.021;
  return (
    <>
      <mesh geometry={geo} material={[body, rim]} castShadow />
      <mesh position={[0, 0, fz + 0.001]} material={front}><planeGeometry args={[W, H]} /></mesh>
      <mesh position={[0, 0, -fz - 0.001]} rotation={[0, Math.PI, 0]} material={back}><planeGeometry args={[W, H]} /></mesh>
    </>
  );
}

function Ticket({ number, scroll, pointer, reduced, spin }: { number: string; scroll: React.RefObject<number>; pointer: React.RefObject<{ x: number; y: number }>; reduced: boolean; spin: number }) {
  const group = useRef<THREE.Group>(null);
  const target = useRef({ x: 0, y: 0 });
  useFrame((state, dt) => {
    const g = group.current; if (!g) return;
    const t = state.clock.elapsedTime;
    const p = scroll.current ?? 0;
    target.current.x = (pointer.current?.y ?? 0) * -0.25 + (reduced ? 0 : Math.sin(t * 0.6) * 0.05);
    target.current.y = (pointer.current?.x ?? 0) * 0.45 + p * Math.PI * 1.15 + spin + (reduced ? 0 : Math.sin(t * 0.35) * 0.12) - 0.38;
    const k = 1 - Math.pow(0.0025, dt);
    g.rotation.x += (target.current.x - g.rotation.x) * k;
    g.rotation.y += (target.current.y - g.rotation.y) * k;
    g.rotation.z = -0.08 + p * 0.12;
    g.position.y = reduced ? 0 : Math.sin(t * 0.9) * 0.06;
  });
  return <group ref={group}><TicketMesh number={number} /></group>;
}

function Orbiters({ reduced, count }: { reduced: boolean; count: number }) {
  const ref = useRef<THREE.Group>(null);
  const gold = useMemo(() => new THREE.MeshPhysicalMaterial({ color: "#E9C46A", metalness: 1, roughness: 0.2 }), []);
  const volt = useMemo(() => new THREE.MeshPhysicalMaterial({ color: "#467BFF", metalness: 0.2, roughness: 0.08, clearcoat: 1, emissive: "#1d3a99", emissiveIntensity: 0.35 }), []);
  const silver = useMemo(() => new THREE.MeshPhysicalMaterial({ color: "#D9DEE7", metalness: 1, roughness: 0.3 }), []);
  useFrame((s) => {
    if (!ref.current || reduced) return;
    const t = s.clock.elapsedTime;
    ref.current.children.forEach((c, i) => {
      const a = t * (0.22 + i * 0.07) + i * 2.1, r = 2.45 + (i % 2) * 0.35;
      c.position.set(Math.cos(a) * r, Math.sin(a * 1.3) * 0.9 + (i - 1) * 0.3, Math.sin(a) * r * 0.55);
      c.rotation.x = t * 0.8 + i; c.rotation.y = t * 0.6;
    });
  });
  const items = [
    <mesh key="ring" material={gold}><torusGeometry args={[0.17, 0.045, 20, 48]} /></mesh>,
    <mesh key="sphere" material={volt}><icosahedronGeometry args={[0.13, 3]} /></mesh>,
    <mesh key="coin" material={silver}><cylinderGeometry args={[0.15, 0.15, 0.035, 40]} /></mesh>,
    <mesh key="spark" material={gold}><octahedronGeometry args={[0.1, 0]} /></mesh>,
  ].slice(0, count);
  return <group ref={ref}>{items.map((m, i) => <group key={i} position={[Math.cos(i * 2.1) * 2.5, (i - 1) * 0.5, Math.sin(i * 2.1) * 1.2]}>{m}</group>)}</group>;
}

function Particles({ count, reduced, burst }: { count: number; reduced: boolean; burst?: number }) {
  const pts = useRef<THREE.Points>(null);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry(); const p = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) { p[i * 3] = (Math.random() - 0.5) * 11; p[i * 3 + 1] = (Math.random() - 0.5) * 6; p[i * 3 + 2] = (Math.random() - 0.5) * 6 - 1; }
    g.setAttribute("position", new THREE.BufferAttribute(p, 3)); return g;
  }, [count]);
  const mat = useMemo(() => new THREE.PointsMaterial({ color: "#E9C46A", size: 0.025, sizeAttenuation: true, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }), []);
  useFrame((s, dt) => {
    if (!pts.current || reduced) return;
    pts.current.rotation.y += dt * 0.02;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const speed = burst ? 0.6 + burst : 0.08;
    for (let i = 0; i < count; i++) { let y = pos.getY(i) + dt * speed * (0.3 + (i % 7) / 7); if (y > 3) y = -3; pos.setY(i, y); }
    pos.needsUpdate = true;
    mat.size = burst ? 0.04 : 0.025;
    void s;
  });
  return <points ref={pts} geometry={geo} material={mat} />;
}

function Studio({ scroll, accent }: { scroll: React.RefObject<number>; accent?: boolean }) {
  const { gl, scene, camera } = useThree();
  const rimRef = useRef<THREE.PointLight>(null);
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    return () => { env.dispose(); pmrem.dispose(); scene.environment = null; };
  }, [gl, scene]);
  useFrame(() => {
    const p = scroll.current ?? 0;
    camera.position.z = 7.1 + p * 1.6;
    camera.position.y = p * -0.4;
    camera.lookAt(0, 0, 0);
    if (rimRef.current) rimRef.current.intensity = (accent ? 26 : 14) + p * 30; // luz azul cresce no scroll
  });
  return (
    <>
      <ambientLight intensity={0.15} />
      <directionalLight position={[3, 4, 5]} intensity={1.6} color="#FFF3D6" />
      <pointLight ref={rimRef} position={[-4, -1.5, -2]} color="#467BFF" intensity={14} distance={14} />
      <pointLight position={[4, -2, 3]} color="#E9C46A" intensity={6} distance={12} />
    </>
  );
}

export type TicketCanvasProps = { number: string; scrollDriven?: boolean; mode?: "hero" | "live"; spin?: number; burst?: number; label?: string };

export default function TicketCanvas({ number, scrollDriven = false, mode = "hero", spin = 0, burst = 0, label }: TicketCanvasProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const scroll = useRef(0);
  const pointer = useRef({ x: 0, y: 0 });
  const [visible, setVisible] = useState(true);
  const [reduced, setReduced] = useState(false);
  const low = useMemo(() => typeof navigator !== "undefined" && ((navigator.hardwareConcurrency ?? 8) <= 4 || matchMedia("(max-width: 760px)").matches), []);

  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)"); setReduced(mq.matches);
    const onMq = () => setReduced(mq.matches); mq.addEventListener("change", onMq);
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { rootMargin: "100px" });
    if (wrap.current) io.observe(wrap.current);
    const onScroll = () => { if (scrollDriven) scroll.current = Math.min(1, Math.max(0, window.scrollY / (window.innerHeight * 1.1))); };
    const onMove = (e: PointerEvent) => { pointer.current = { x: (e.clientX / window.innerWidth) * 2 - 1, y: (e.clientY / window.innerHeight) * 2 - 1 }; };
    window.addEventListener("scroll", onScroll, { passive: true }); window.addEventListener("pointermove", onMove, { passive: true });
    onScroll();
    return () => { io.disconnect(); mq.removeEventListener("change", onMq); window.removeEventListener("scroll", onScroll); window.removeEventListener("pointermove", onMove); };
  }, [scrollDriven]);

  return (
    <div ref={wrap} className="h-full w-full" role="img" aria-label={label ?? `Bilhete digital tridimensional com o número da sorte ${number}`}>
      <Canvas
        frameloop={!visible ? "never" : reduced ? "demand" : "always"}
        dpr={low ? [1, 1.25] : [1, 1.75]}
        camera={{ position: [0, 0, 7.1], fov: 34 }}
        gl={{ antialias: !low, alpha: true, powerPreference: "high-performance", toneMapping: THREE.ACESFilmicToneMapping, outputColorSpace: THREE.SRGBColorSpace }}
      >
        <Studio scroll={scroll} accent={mode === "live"} />
        <Ticket number={number} scroll={scroll} pointer={pointer} reduced={reduced} spin={spin} />
        <Orbiters reduced={reduced} count={low ? 2 : 4} />
        <Particles count={low ? 90 : mode === "live" ? 420 : 220} reduced={reduced} burst={burst} />
      </Canvas>
    </div>
  );
}
