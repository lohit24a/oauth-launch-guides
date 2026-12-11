"use client";
// Copy prepared text. If the browser refuses, the text is shown to be selected by hand.
import { useState } from "react";

export function CopyButton({ text, label, done }: { text: string; label: string; done: string }) {
  const [message, setMessage] = useState("");
  const [manual, setManual] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(text); setMessage(done); setManual(false); }
    catch { setMessage("Couldn't copy automatically. Select the text below."); setManual(true); }
  }
  return (
    <div className="g-copy">
      <button type="button" className="secondary" onClick={() => void copy()}>{label}</button>
      <span role="status" className="g-share-msg">{message}</span>
      {manual ? <textarea readOnly value={text} rows={6} aria-label={label} onFocus={(e) => e.currentTarget.select()} /> : null}
    </div>
  );
}
