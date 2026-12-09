// The signature 2.5D tile: a layered slab with a raised badge, and, when a gate applies at the stage, a small shield docked on
// the slab's corner. Colour and edge style come from the validated state only (dashed outline = not established or depends on
// answers); the glyph names the stage. Decorative: the state is always also written as text beside it, and no tile or colour
// means a setup step has been completed.
import type { NodeState } from "../../../src/lib/guide/view.ts";
import { Icon, type IconName } from "./Icon.tsx";

type Skin = { top: string; left: string; right: string; ring: string; solid: boolean };
const SKIN: Record<NodeState, Skin> = {
  established: { top: "url(#g-top-ok)", left: "url(#g-l-ok)", right: "url(#g-r-ok)", ring: "#2563EB", solid: true },
  conditions: { top: "url(#g-top-cond)", left: "url(#g-l-cond)", right: "url(#g-r-cond)", ring: "#92400E", solid: true },
  gated: { top: "url(#g-top-gate)", left: "url(#g-l-gate)", right: "url(#g-r-gate)", ring: "#1D4ED8", solid: true },
  restricted: { top: "url(#g-top-res)", left: "url(#g-l-res)", right: "url(#g-r-res)", ring: "#B91C1C", solid: true },
  not_supported: { top: "url(#g-top-off)", left: "url(#g-l-off)", right: "url(#g-r-off)", ring: "#475569", solid: true },
  not_established: { top: "rgba(241,245,249,.85)", left: "none", right: "none", ring: "#64748B", solid: false },
  depends: { top: "#EFF6FF", left: "none", right: "none", ring: "#2563EB", solid: false },
};

export function LaunchTile({ state, icon, gate }: { state: NodeState; icon: IconName; gate?: NodeState | undefined }) {
  const k = SKIN[state];
  const g = gate ? SKIN[gate] : null;
  return (
    <svg className={`g-tile g-tile--${state}`} width="112" height="104" viewBox="0 0 112 104" fill="none" aria-hidden="true" focusable="false">
      <ellipse cx="56" cy="88" rx="47" ry="10" fill="#0F172A" opacity=".07" />
      <path d="M56 30 110 56 56 82 2 56Z" fill="#0F172A" opacity={k.solid ? ".035" : ".02"} />
      {k.solid ? (
        <>
          <path d="M8 44 56 66v14L8 58Z" fill={k.left} />
          <path d="M104 44 56 66v14l48-22Z" fill={k.right} />
          <path d="M56 22 104 44 56 66 8 44Z" fill={k.top} />
          <path d="M56 28 92 44 56 60 20 44Z" fill="#fff" opacity=".38" />
          <path d="M8 44 56 22l48 22" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" opacity=".95" />
        </>
      ) : (
        <path d="M56 22 104 44 56 66 8 44Z M8 44v14l48 22 48-22V44" fill={k.top} stroke={k.ring} strokeWidth="1.6" strokeDasharray="5 4" strokeLinejoin="round" />
      )}
      <circle cx="56" cy="41" r="17" fill="#0F172A" opacity=".1" />
      <circle cx="56" cy="36" r="17" fill="#fff" stroke={k.ring} strokeWidth="2" strokeDasharray={k.solid ? undefined : "4 3"} />
      <g transform="translate(44.5 24.5)" style={{ color: k.ring }}><Icon name={icon} size={23} /></g>
      {g ? (
        <g>
          <circle cx="94" cy="72" r="11.5" fill="#fff" stroke={g.ring} strokeWidth="2" strokeDasharray={g.solid ? undefined : "3 2.5"} />
          <g transform="translate(87 65)" style={{ color: g.ring }}><Icon name="shield" size={14} /></g>
        </g>
      ) : null}
    </svg>
  );
}

const STOPS: Array<[string, string, string]> = [
  ["ok", "#DBEAFE", "#CCFBF1"], ["cond", "#FEF3C7", "#FFFBEB"], ["gate", "#BFDBFE", "#EFF6FF"], ["res", "#FEE2E2", "#FEF2F2"], ["off", "#E2E8F0", "#F1F5F9"],
];
const SIDES: Record<string, [string, string, string, string]> = {
  ok: ["#60A5FA", "#93C5FD", "#93C5FD", "#BFDBFE"], cond: ["#F59E0B", "#FBBF24", "#FBBF24", "#FDE68A"], gate: ["#2563EB", "#3B82F6", "#3B82F6", "#60A5FA"],
  res: ["#DC2626", "#F87171", "#F87171", "#FCA5A5"], off: ["#64748B", "#94A3B8", "#94A3B8", "#CBD5E1"],
};

/** Gradients shared by every tile on the page (defined once, referenced by id). */
export function TileDefs() {
  return (
    <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: "absolute" }}>
      <defs>
        {STOPS.map(([id, a, b]) => (
          <g key={id}>
            <linearGradient id={`g-top-${id}`} x1="8" y1="22" x2="104" y2="66" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>
            <linearGradient id={`g-l-${id}`} x1="8" y1="44" x2="56" y2="80" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor={SIDES[id]![0]} /><stop offset="1" stopColor={SIDES[id]![1]} /></linearGradient>
            <linearGradient id={`g-r-${id}`} x1="104" y1="44" x2="56" y2="80" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor={SIDES[id]![3]} /><stop offset="1" stopColor={SIDES[id]![2]} /></linearGradient>
          </g>
        ))}
      </defs>
    </svg>
  );
}

/** A tiny swatch for the legend: the same slab at 28px, so the legend and the graphic cannot drift apart. */
export function LegendMark({ state, gate }: { state: NodeState; gate?: boolean }) {
  const k = SKIN[state];
  return (
    <svg className="g-mark" width="30" height="26" viewBox="0 0 30 26" fill="none" aria-hidden="true" focusable="false">
      {gate ? (
        <>
          <rect x="3" y="3" width="24" height="20" rx="5" fill="#fff" stroke="#1D4ED8" strokeWidth="1.5" />
          <g transform="translate(9 7)" style={{ color: "#1D4ED8" }}><Icon name="shield" size={12} /></g>
        </>
      ) : k.solid ? (
        <>
          <path d="M2 11 15 17v5L2 16Z" fill={k.left} /><path d="M28 11 15 17v5l13-6Z" fill={k.right} /><path d="M15 5 28 11 15 17 2 11Z" fill={k.top} stroke="#fff" strokeOpacity=".8" strokeWidth=".8" />
        </>
      ) : (
        <path d="M15 5 28 11 15 17 2 11Z M2 11v5l13 6 13-6v-5" fill={k.top} stroke={k.ring} strokeWidth="1.3" strokeDasharray="3 2.5" strokeLinejoin="round" />
      )}
    </svg>
  );
}
