/** Fallback sem WebGL: bilhete em camadas com metal simulado por gradientes (não finge ser 3D interativo). */
export function StaticTicket({ number, size = "lg" }: { number: string; size?: "lg" | "md" }) {
  const w = size === "lg" ? "min(30rem, 86vw)" : "20rem";
  return (
    <div style={{ width: w, aspectRatio: "34 / 19", position: "relative", transform: "rotate(-6deg)" }} aria-label={`Bilhete digital número ${number}`} role="img">
      <div style={{ position: "absolute", inset: 0, borderRadius: 22, transform: "translate(14px, 18px)", background: "rgb(70 123 255 / .18)", filter: "blur(22px)" }} />
      <div className="static-ticket" style={{ position: "absolute", inset: 0 }}>
        <div style={{ position: "absolute", inset: "7% 6%", display: "grid", gridTemplateColumns: "1fr auto", gap: "6%" }}>
          <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            <div><div style={{ color: "#E9C46A", fontWeight: 600, fontSize: "clamp(.9rem, 2.4vw, 1.2rem)" }}>PremiaClub</div><div style={{ color: "rgb(245 247 250 / .6)", fontSize: ".75rem" }}>Bilhete digital</div></div>
            <div className="tabular" style={{ fontWeight: 650, letterSpacing: "-.04em", fontSize: "clamp(2.2rem, 7vw, 3.6rem)", lineHeight: 1, background: "linear-gradient(135deg,#F6DE9B,#E9C46A 50%,#B8943F)", WebkitBackgroundClip: "text", color: "transparent", textShadow: "0 2px 0 rgb(0 0 0 / .15)" }}>{number}</div>
            <div style={{ color: "rgb(245 247 250 / .5)", fontSize: ".7rem" }}>Sandbox · sem validade comercial</div>
          </div>
          <div style={{ borderLeft: "2px dotted rgb(233 196 106 / .5)", paddingLeft: "1rem", writingMode: "vertical-rl", color: "#E9C46A", fontWeight: 600, display: "grid", placeItems: "center" }} className="tabular">{number}</div>
        </div>
      </div>
    </div>
  );
}
