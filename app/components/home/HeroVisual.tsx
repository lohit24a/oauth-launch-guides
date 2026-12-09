// The hero illustration: an original 2.5D launch path built from the same LaunchTile skins as the guide (key, flask, gate,
// rocket), floating permission tiles, a faint plate and connected lines. It is decorative (hidden from assistive technology)
// and generic: it shows no real application and no real status, which the visible caption says. TileDefs is rendered once by
// the page, so the gradients are shared.
import { Icon, type IconName } from "../guide/Icon.tsx";
import { LaunchTile } from "../guide/LaunchTile.tsx";
import type { NodeState } from "../../../src/lib/guide/view.ts";

const TILES: Array<{ state: NodeState; icon: IconName; gate?: NodeState; x: number; y: number }> = [
  { state: "established", icon: "key", x: 2, y: 62 },
  { state: "established", icon: "flask", x: 25, y: 45 },
  { state: "gated", icon: "shield", gate: "gated", x: 48, y: 28 },
  { state: "depends", icon: "rocket", x: 71, y: 10 },
];
const FLOATS: Array<{ icon: IconName; x: number; y: number; r: number; teal?: boolean }> = [
  { icon: "user", x: 2, y: 36, r: -8 },
  { icon: "file", x: 32, y: 14, r: 6, teal: true },
  { icon: "building", x: 62, y: 62, r: -5 },
  { icon: "shield-check", x: 82, y: 40, r: 7, teal: true },
];

export function HeroVisual() {
  return (
    <figure className="h-figure" style={{ margin: 0 }}>
      <div className="h-visual" aria-hidden="true">
        <svg className="h-vis-lines" viewBox="0 0 100 88" preserveAspectRatio="none" focusable="false">
          <defs>
            <linearGradient id="h-line" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#60A5FA" /><stop offset="1" stopColor="#2DD4BF" /></linearGradient>
          </defs>
          <path className="h-vis-plate" d="M50 33 98 55 50 77 2 55Z" />
          <path className="h-vis-line h-vis-line--solid" pathLength={1} d="M16 70 C 24 70, 28 55, 38 53 C 47 51, 50 39, 61 37.5" />
          <path className="h-vis-line h-vis-line--dash" d="M61 37.5 C 70 36, 74 24, 85 21" />
        </svg>
        {TILES.map((t, i) => (
          <div key={t.icon} className="h-tile" style={{ ["--x" as string]: t.x, ["--y" as string]: t.y, ["--i" as string]: i }}>
            <LaunchTile state={t.state} icon={t.icon} gate={t.gate} />
          </div>
        ))}
        {FLOATS.map((f) => (
          <span key={f.icon} className={`h-float${f.teal ? " h-float--teal" : ""}`} style={{ ["--x" as string]: f.x, ["--y" as string]: f.y, ["--r" as string]: `${f.r}deg` }}><Icon name={f.icon} size={22} /></span>
        ))}
      </div>
      <figcaption className="h-visual-cap">An illustration of a launch path, not a real application.</figcaption>
    </figure>
  );
}
