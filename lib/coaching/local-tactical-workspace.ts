import { calendarSnapshotSchema, type CalendarSnapshot } from "../calendar/client";
import { serializeDomain, type DomainBundle } from "../domain/validation";
import { coachingSample } from "./sample";
import { PresentationPinError, presentationSchema, validatePresentation, type Presentation } from "../presentations/contracts";
import { sameDocument } from "../designer/attachments";

export const LOCAL_TACTICAL_ORG = "c7h-local-coaching";
const DATABASE = "football-formation.c7h.isolated";
const STORE = "workspace";
const KEY = "coaching";
const PRESENTATIONS = "presentations";
const RECOVERY_SEAL_MESSAGE = "Recovered history is read only. Continue in an independent workspace using a verified backup.";
type SavedWorkspace = { current: CalendarSnapshot; previous: CalendarSnapshot | null; recoveredReadOnly?: true };

export function isLocalTacticalHost(host: string) {
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

export function localTacticalWorkspace() {
  const bundle = coachingSample();
  return calendarSnapshotSchema.parse({
    version: 0,
    bundle: Object.fromEntries(Object.entries(bundle).map(([key, value]) => [
      key, key === "organizationId" ? LOCAL_TACTICAL_ORG : Array.isArray(value)
        ? value.map(record => ({ ...record, organizationId: LOCAL_TACTICAL_ORG })) : value,
    ])),
  });
}

export function checkedLocalSnapshot(raw: unknown): CalendarSnapshot {
  const snapshot = calendarSnapshotSchema.parse(raw);
  if (snapshot.bundle.organizationId !== LOCAL_TACTICAL_ORG) throw new Error("This backup belongs to a different organisation.");
  serializeDomain(snapshot.bundle);
  return snapshot;
}

const histories = ["events", "sessions", "templates", "exercises", "scenes", "documents"] as const;
const revisionKey = (record: { id: string; revision: number }) => JSON.stringify([record.id, record.revision]);

/** The local writer inherits immutable pins and history from the coaching write contract. */
export function nextLocalSnapshot(current: CalendarSnapshot, base: CalendarSnapshot, bundle: DomainBundle): CalendarSnapshot {
  if (base.version !== current.version || !sameDocument(base.bundle, current.bundle))
    throw new Error("Another tab changed this workspace. Download your draft or reload before saving again.");
  const next = checkedLocalSnapshot({ version: current.version + 1, bundle });
  for (const collection of histories) {
    const index = new Map(next.bundle[collection].map(item => [revisionKey(item), item]));
    for (const prior of current.bundle[collection]) {
      if (!sameDocument(index.get(revisionKey(prior)), prior))
        throw new Error("Saved history is immutable. Use a fresh revision and keep the original reference.");
    }
  }
  return next;
}

function openWorkspace(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let blocked = false;
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Close other local workspace tabs before reopening storage."));
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

async function transact<T, RecordType = SavedWorkspace>(mode: IDBTransactionMode, operation: (saved: RecordType | undefined, workspace: SavedWorkspace | undefined) => { value: T; write?: RecordType; quarantine?: RecordType }, key = KEY) {
  if (!isLocalTacticalHost(window.location.hostname)) throw new Error("Local tactical storage requires a loopback origin.");
  const db = await openWorkspace();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode, { durability: "strict" });
      const store = tx.objectStore(STORE);
      let output: T, cause: unknown;
      tx.oncomplete = () => resolve(output);
      tx.onabort = () => reject(cause ?? tx.error ?? new Error("Local save was interrupted. Reopen the workspace before retrying."));
      // Queue the coaching read first. Recovery and presentation writes share this store and transaction scope.
      const coaching = key === PRESENTATIONS ? store.get(KEY) : undefined;
      const read = store.get(key);
      read.onsuccess = () => {
        try {
          const result = operation(read.result, coaching?.result);
          output = result.value;
          if (result.quarantine) store.add(result.quarantine, `quarantine:${crypto.randomUUID()}`);
          if (result.write) store.put(result.write, key);
        } catch (error) { cause = error; tx.abort(); }
      };
    });
  } finally { db.close(); }
}

export function loadLocalTacticalWorkspace() {
  return transact("readonly", saved => ({ value: {
    snapshot: saved === undefined ? localTacticalWorkspace() : checkedLocalSnapshot(saved.current),
    recoveredReadOnly: saved?.recoveredReadOnly === true,
  } }));
}

export function loadPreviousTacticalSnapshot() {
  return transact("readonly", saved => ({ value: saved?.previous ? checkedLocalSnapshot(saved.previous) : null }));
}

export function commitLocalTacticalWorkspace(base: CalendarSnapshot, bundle: DomainBundle) {
  return transact("readwrite", saved => {
    if (saved?.recoveredReadOnly) throw new Error(RECOVERY_SEAL_MESSAGE);
    const current = saved === undefined ? localTacticalWorkspace() : checkedLocalSnapshot(saved.current);
    const next = nextLocalSnapshot(current, base, bundle);
    return { value: next, write: { current: next, previous: current } };
  });
}

/** Recovery is explicit, applies only to unreadable current data, and retains the damaged record. */
export function recoverPreviousTacticalSnapshot() {
  return transact<CalendarSnapshot>("readwrite", saved => {
    if (!saved?.previous) throw new Error("No verified previous snapshot exists.");
    let healthy = true;
    try { checkedLocalSnapshot(saved.current); } catch { healthy = false; }
    if (healthy) throw new Error("The current snapshot is valid. Download the prior version or import it into an independent workspace instead.");
    const previous = checkedLocalSnapshot(saved.previous);
    const next = checkedLocalSnapshot({ ...previous, version: previous.version + 2 });
    return { value: next, write: { current: next, previous, recoveredReadOnly: true }, quarantine: saved };
  });
}

function presentationSnapshot(saved: SavedWorkspace | undefined, base: CalendarSnapshot) {
  const current = saved === undefined ? localTacticalWorkspace() : checkedLocalSnapshot(saved.current);
  if (base.version !== current.version || !sameDocument(base.bundle, current.bundle)) {
    throw new Error("Another tab changed the coaching records. Reload the coaching workspace before using presentations.");
  }
  return current;
}

function presentationJournal(raw: unknown) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 1000) throw new Error("Local presentation history is invalid.");
  const records = raw.map(item => presentationSchema.parse(item)), revisions = new Map<string, number>();
  for (const item of records) {
    if (item.organizationId !== LOCAL_TACTICAL_ORG) throw new Error("Local presentation organisation mismatch.");
    const expected = (revisions.get(item.id) ?? 0) + 1;
    if (item.revision !== expected) throw new Error("Local presentation history contains an invalid revision sequence.");
    revisions.set(item.id, item.revision);
  }
  return records;
}

export function loadLocalPresentations(base: CalendarSnapshot, id?: string) {
  return transact<{ records: Presentation[]; unavailableRevisions: number }, unknown>("readonly", (saved, workspace) => {
    const { bundle } = presentationSnapshot(workspace, base);
    const journal = presentationJournal(saved);
    if (workspace?.recoveredReadOnly) {
      const records = journal.filter(item => {
        try { validatePresentation(item, bundle); return true; }
        catch (error) {
          if (error instanceof PresentationPinError) return false;
          throw error;
        }
      });
      // List each exact available revision. A lost latest pin never resolves to an older revision.
      return { value: {
        records: id ? records.filter(item => item.id === id) : records,
        unavailableRevisions: journal.length - records.length,
      } };
    }
    const valid = journal.map(item => validatePresentation(item, bundle));
    const records = id ? valid.filter(item => item.id === id) : [...new Map(valid.map(item => [item.id, item])).values()];
    return { value: { records, unavailableRevisions: 0 } };
  }, PRESENTATIONS);
}

export function saveLocalPresentation(base: CalendarSnapshot, expected: number, draft: Presentation) {
  return transact<Presentation, unknown>("readwrite", (saved, workspace) => {
    if (workspace?.recoveredReadOnly) throw new Error(RECOVERY_SEAL_MESSAGE);
    const { bundle } = presentationSnapshot(workspace, base);
    const records = presentationJournal(saved).map(item => validatePresentation(item, bundle));
    if ((records.findLast(item => item.id === draft.id)?.revision ?? 0) !== expected) throw new Error("The local presentation changed. Reopen its current revision before saving.");
    const value = validatePresentation({ ...draft, revision: expected + 1 }, bundle), write = [...records, value];
    if (write.length > 1000 || new TextEncoder().encode(JSON.stringify(write)).byteLength > 1024 * 1024) throw new Error("Local presentation history exceeds the storage limit.");
    return { value, write };
  }, PRESENTATIONS);
}
