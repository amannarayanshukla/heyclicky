export function LessonFigure({ lesson, stage }: { lesson: string; stage: string }) {
  if (lesson === "mirror") return <Mirror stage={stage} />;
  if (lesson === "ohm") return <Ohm />;
  if (lesson === "coulomb") return <Coulomb />;
  if (lesson === "raoult") return <Raoult />;
  if (lesson === "balance") return <Balance />;
  return null;
}

function Mirror({ stage }: { stage: string }) {
  const showRays = stage === "u" || stage === "v" || stage === "f" || stage === "sign" || stage === "why" || stage === "sum" || stage === "example";
  const showV = stage === "v" || stage === "f" || stage === "sum" || stage === "why" || stage === "example" || stage === "magnify";
  const showF = stage === "f" || stage === "sign" || stage === "sum" || stage === "why" || stage === "example";
  return (
    <svg viewBox="0 0 360 200" style={{ width: "100%", height: 190, background: "#fff", borderRadius: 8 }}>
      <text x="16" y="28" fontSize="18" fill="#2B2620" fontFamily="system-ui, sans-serif">1/v + 1/u = 1/f</text>
      {showRays && (
        <>
          <line x1="24" y1="120" x2="300" y2="120" stroke="#7a6f60" strokeWidth="1.5" />
          <path d="M250 48 Q286 120 250 192" fill="none" stroke="#2B2620" strokeWidth="3" />
          <line x1="70" y1="120" x2="70" y2="62" stroke="#E53935" strokeWidth="3" />
          <polygon points="70,58 66,70 74,70" fill="#E53935" />
          <text x="48" y="54" fontSize="14" fill="#E53935">object</text>
          <text x="78" y="114" fontSize="14" fill="#E53935">u</text>
          <text x="242" y="112" fontSize="13" fill="#2B2620">P</text>
        </>
      )}
      {showF && (
        <>
          <circle cx="210" cy="120" r="3.5" fill="#3E6E8E" />
          <text x="200" y="140" fontSize="14" fill="#3E6E8E">F</text>
          <text x="168" y="156" fontSize="13" fill="#3E6E8E">f</text>
        </>
      )}
      {showV && (
        <>
          <line x1="150" y1="120" x2="150" y2="78" stroke="#5C7A63" strokeWidth="3" />
          <text x="124" y="72" fontSize="14" fill="#5C7A63">image</text>
          <text x="156" y="114" fontSize="14" fill="#5C7A63">v</text>
        </>
      )}
      {stage === "sign" && <text x="24" y="184" fontSize="13" fill="#B4622B">light to the right, so the object distance u is negative</text>}
    </svg>
  );
}

function Ohm() {
  return (
    <svg viewBox="0 0 360 180" style={{ width: "100%", height: 170, background: "#fff", borderRadius: 8 }}>
      <text x="16" y="28" fontSize="18" fill="#2B2620">V = IR</text>
      <line x1="50" y1="150" x2="50" y2="50" stroke="#2B2620" />
      <line x1="50" y1="150" x2="220" y2="150" stroke="#2B2620" />
      <line x1="50" y1="150" x2="200" y2="60" stroke="#3E6E8E" strokeWidth="3" />
      <text x="28" y="48" fontSize="13" fill="#2B2620">V</text>
      <text x="224" y="154" fontSize="13" fill="#2B2620">I</text>
      <text x="120" y="90" fontSize="14" fill="#3E6E8E">slope is R</text>
    </svg>
  );
}

function Coulomb() {
  return (
    <svg viewBox="0 0 360 170" style={{ width: "100%", height: 160, background: "#fff", borderRadius: 8 }}>
      <text x="16" y="28" fontSize="16" fill="#2B2620">F = k |q1 q2| / r^2</text>
      <circle cx="90" cy="100" r="16" fill="#E53935" />
      <circle cx="250" cy="100" r="16" fill="#3E6E8E" />
      <text x="84" y="105" fontSize="14" fill="#fff">+</text>
      <text x="244" y="105" fontSize="14" fill="#fff">+</text>
      <line x1="110" y1="100" x2="230" y2="100" stroke="#2B2620" />
      <text x="160" y="92" fontSize="14" fill="#2B2620">r</text>
      <text x="40" y="150" fontSize="13" fill="#E53935">repel</text>
    </svg>
  );
}

function Raoult() {
  return (
    <svg viewBox="0 0 360 160" style={{ width: "100%", height: 150, background: "#fff", borderRadius: 8 }}>
      <text x="16" y="26" fontSize="16" fill="#2B2620">p = x p0</text>
      <rect x="40" y="70" width="90" height="60" fill="none" stroke="#2B2620" />
      <rect x="200" y="70" width="90" height="60" fill="none" stroke="#2B2620" />
      <text x="52" y="150" fontSize="12" fill="#5C5548">pure</text>
      <text x="206" y="150" fontSize="12" fill="#5C5548">solution, smaller x</text>
    </svg>
  );
}

function Balance() {
  return (
    <svg viewBox="0 0 360 120" style={{ width: "100%", height: 110, background: "#fff", borderRadius: 8 }}>
      <text x="16" y="40" fontSize="16" fill="#2B2620">count each element, both sides</text>
      <text x="16" y="78" fontSize="16" fill="#2B2620">change the number in front</text>
    </svg>
  );
}
