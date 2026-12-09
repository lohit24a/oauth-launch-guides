// An unsupported scenario is shown as such, with the supported options; it is never silently replaced by another one.
import "./guide/guide.css";

export function UnsupportedScenario({ requested, supported, basePath }: { requested: string; supported: string[]; basePath: string }) {
  return (
    <div className="g-wrap g-unsupported">
      <div className="box warn">
        <h1>This scenario is not available for this guide</h1>
        <p>The link asks for <code>{requested}</code>, which this saved guide does not contain, so no result is shown for it.</p>
        <ul>{supported.map((k) => <li key={k || "default"}><a href={k ? `${basePath}?${k}` : basePath}>{k ? k.replace(/=/g, ": ").replace(/&/g, ", ") : "No selection (supported range)"}</a></li>)}</ul>
      </div>
    </div>
  );
}
