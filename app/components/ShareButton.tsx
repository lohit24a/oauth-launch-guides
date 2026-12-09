"use client";
// Share the current frozen result. A reviewed guide first saves a frozen copy, so later updates cannot change what was
// shared; the selected scenario stays in the link.
import { useState } from "react";
import { Icon } from "./guide/Icon.tsx";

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
      try { await navigator.clipboard.writeText(link); setMessage("Link copied. It keeps your selected scenario and this saved version."); }
      catch { setMessage("Couldn't copy automatically. Copy the link below; it keeps your selected scenario and this saved version."); }
    } finally { setBusy(false); }
  }

  return (
    <div className="g-share">
      <button type="button" className="secondary g-share-btn" onClick={() => void share()} disabled={busy}><Icon name="link" size={16} />Share this guide</button>
      <span role="status" className="g-share-msg">{message}</span>
      {url ? <p className="g-share-url"><label>Share link <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} /></label></p> : null}
    </div>
  );
}
