"use client";

import { useState } from "react";
import { checkedLocalSnapshot, loadPreviousTacticalSnapshot, recoverPreviousTacticalSnapshot } from "@/lib/coaching/local-tactical-workspace";
import type { CalendarSnapshot } from "@/lib/calendar/client";
import { MAX_DOMAIN_JSON_BYTES } from "@/lib/domain/validation";
import { useCoaching } from "./CoachingProvider";

function download(snapshot: CalendarSnapshot) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(checkedLocalSnapshot(snapshot))], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url; link.download = `football-coaching-backup-v${snapshot.version}.json`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function LocalWorkspaceBackups() {
  const { snapshot, blocked, loading, busy, dirty, commit, reload, localTactical } = useCoaching();
  const [message, setMessage] = useState(""), [working, setWorking] = useState(false);
  const disabled = working || busy || loading || dirty;
  async function run(operation: () => Promise<void>) {
    setWorking(true); setMessage("");
    try { await operation(); } catch (error) { setMessage(error instanceof Error ? error.message : "Local backup operation failed."); }
    finally { setWorking(false); }
  }
  return <details className="calendar-connection"><summary>Local coaching backups</summary>
    <p>Downloads include exact sessions, scenes and historical revisions. Import requires a verified backup that retains this workspace’s saved history.</p>
    <button type="button" disabled={disabled || !localTactical} onClick={() => void run(async () => download(snapshot))}>Download local snapshot</button>
    <button type="button" disabled={disabled} onClick={() => void run(async () => {
      const previous = await loadPreviousTacticalSnapshot();
      if (!previous) throw new Error("No verified previous snapshot exists.");
      download(previous);
    })}>Download previous snapshot</button>
    {blocked && !localTactical && <button type="button" disabled={disabled} onClick={() => {
      if (!window.confirm("Open the last valid snapshot in read-only recovery? The damaged record will be retained separately.")) return;
      void run(async () => { await recoverPreviousTacticalSnapshot(); await reload(); setMessage("Previous valid snapshot recovered."); });
    }}>Recover previous snapshot</button>}
    <label>Import local snapshot<input type="file" disabled={disabled || blocked} accept=".json,application/json" onChange={event => {
      const file = event.currentTarget.files?.[0]; event.currentTarget.value = "";
      if (!file) return;
      void run(async () => {
        if (file.size > MAX_DOMAIN_JSON_BYTES) throw new Error("Local backup exceeds 10 MiB.");
        const backup = checkedLocalSnapshot(JSON.parse(await file.text()));
        if (!window.confirm(`Import local backup v${backup.version} without replacing saved revisions?`)) return;
        await commit(snapshot, backup.bundle);
        setMessage("Verified backup imported.");
      });
    }} /></label>
    {message && <p role="status">{message}</p>}
  </details>;
}
