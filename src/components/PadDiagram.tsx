import type { PadState } from "../lib/types";

export function PadDiagram({ pad }: { pad: PadState }) {
  const dpad = [
    { d: "M40 22h12v18h18v12H52v18H40V52H22V40h18z", on: pad.up },
    { d: "M40 22h12v18h18v12H52v18H40V52H22V40h18z", on: pad.down, transform: "rotate(180 52 52)" },
    { d: "M40 22h12v18h18v12H52v18H40V52H22V40h18z", on: pad.left, transform: "rotate(-90 52 52)" },
    { d: "M40 22h12v18h18v12H52v18H40V52H22V40h18z", on: pad.right, transform: "rotate(90 52 52)" },
  ];

  return (
    <svg className="pad-svg" viewBox="0 0 320 150" role="img" aria-label="Controller state">
      <defs>
        <linearGradient id="padBody" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2a3138" />
          <stop offset="100%" stopColor="#1a1f24" />
        </linearGradient>
      </defs>
      <rect x="2" y="8" width="316" height="134" rx="24" fill="url(#padBody)" stroke="rgba(255,255,255,0.12)" />
      <rect x="18" y="24" width="284" height="102" rx="16" fill="rgba(0,0,0,0.18)" />
      {dpad.map((arm, index) => (
        <path
          key={index}
          d={arm.d}
          transform={arm.transform}
          fill={arm.on ? "#2f7bff" : "#3a434c"}
          stroke={arm.on ? "#7fb2ff" : "rgba(255,255,255,0.08)"}
          strokeWidth="1.5"
        />
      ))}

      <g>
        <circle cx="196" cy="86" r="20" fill={pad.b ? "#2f7bff" : "#3a434c"} stroke={pad.b ? "#7fb2ff" : "rgba(255,255,255,0.08)"} strokeWidth="1.5" />
        <text x="196" y="92" textAnchor="middle" className="pad-btn-label" fill={pad.b ? "#fff" : "#9aa7b3"}>
          B
        </text>
        <circle cx="248" cy="66" r="20" fill={pad.a ? "#2f7bff" : "#3a434c"} stroke={pad.a ? "#7fb2ff" : "rgba(255,255,255,0.08)"} strokeWidth="1.5" />
        <text x="248" y="72" textAnchor="middle" className="pad-btn-label" fill={pad.a ? "#fff" : "#9aa7b3"}>
          A
        </text>
      </g>

      <g>
        <rect x="146" y="108" width="44" height="14" rx="7" fill={pad.select ? "#2f7bff" : "#39424b"} />
        <text x="168" y="118" textAnchor="middle" className="pad-mini-label" fill={pad.select ? "#fff" : "#8d99a4"}>
          SELECT
        </text>
        <rect x="198" y="108" width="44" height="14" rx="7" fill={pad.start ? "#2f7bff" : "#39424b"} />
        <text x="220" y="118" textAnchor="middle" className="pad-mini-label" fill={pad.start ? "#fff" : "#8d99a4"}>
          START
        </text>
      </g>

      <text x="196" y="42" textAnchor="middle" className="pad-label">
        PLAYER 1
      </text>
    </svg>
  );
}
