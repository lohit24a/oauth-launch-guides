"use client";
// Share the current frozen result. A reviewed guide first saves a frozen copy, so later updates cannot change what was
// shared; the selected scenario stays in the link.
import { useState } from "react";

export function ShareButton({ curatedSlug }: { curatedSlug?: string }) {
  const [message, setMessage] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);

  async function share() {
    setBusy(true);
    setMessage("");
    try {
      let link = window.location.href;
      if (curatedSlug) {
        const res = await fetch("/api/share", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ slug: curatedSlug }) });
        const body = (await res.json()) as { path?: string };
        if (!res.ok || !body.path?.startsWith("/g/")) { setMessage("A share copy could not be saved."); return; }
        link = `${window.location.origin}${body.path}${window.location.search}`;
      }
      setUrl(link);
      try { await navigator.clipboard.writeText(link); setMessage("Link copied."); }
      catch { setMessage("Copy the link below."); }
    } finally { setBusy(false); }
  }

  return (
    <div>
      <button type="button" className="secondary" onClick={() => void share()} disabled={busy}>Share this guide</button>{" "}
      <span role="status">{message}</span>
      {url ? <p><label>Share link <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} /></label></p> : null}
    </div>
  );
}
