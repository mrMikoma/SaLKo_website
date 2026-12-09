// The interactive checklist at /tarkistuslista (docs/CHECKLIST.md): the shape
// of data/checklists/*.json and the pure helpers for ticks and progress.

export type ChecklistEntry =
  | { item: string; response: string }
  | { divider: string }
  | { heading: string };

export type ChecklistPhase = {
  id: string;
  title: string;
  entries: ChecklistEntry[];
};

export type ReferenceTable = {
  title: string;
  rows: string[][];
  note?: string;
};

export type Checklist = {
  id: string;
  aircraft: string;
  title: string;
  // Changes when the content changes: ticks saved under another revision are dropped
  revision: string;
  status: "draft" | "approved";
  statusText: string;
  source: string;
  normal: ChecklistPhase[];
  emergency: ChecklistPhase[];
  speeds: ReferenceTable;
  limits: ReferenceTable;
};

export type ItemEntry = Extract<ChecklistEntry, { item: string }>;

export function isItem(entry: ChecklistEntry): entry is ItemEntry {
  return "item" in entry;
}

// Ids of the tickable lines of a phase: the phase id and the line's place
export function itemIds(phase: ChecklistPhase): string[] {
  const ids: string[] = [];
  phase.entries.forEach((entry, index) => {
    if (isItem(entry)) ids.push(`${phase.id}:${index}`);
  });
  return ids;
}

export function phaseProgress(phase: ChecklistPhase, checked: ReadonlySet<string>) {
  const ids = itemIds(phase);
  const done = ids.filter((id) => checked.has(id)).length;
  return { done, total: ids.length, complete: ids.length > 0 && done === ids.length };
}

export function totalProgress(phases: ChecklistPhase[], checked: ReadonlySet<string>) {
  let done = 0;
  let total = 0;
  for (const phase of phases) {
    const progress = phaseProgress(phase, checked);
    done += progress.done;
    total += progress.total;
  }
  return { done, total };
}

// The first phase with something left to do, null when all are done
export function firstOpenPhase(
  phases: ChecklistPhase[],
  checked: ReadonlySet<string>
): ChecklistPhase | null {
  return phases.find((phase) => !phaseProgress(phase, checked).complete) ?? null;
}

// The first unticked line of a phase, which the page highlights
export function nextItemId(phase: ChecklistPhase, checked: ReadonlySet<string>): string | null {
  return itemIds(phase).find((id) => !checked.has(id)) ?? null;
}

// The last ticked line of a phase, which "undo" takes back
export function lastTickedId(phase: ChecklistPhase, checked: ReadonlySet<string>): string | null {
  return [...itemIds(phase)].reverse().find((id) => checked.has(id)) ?? null;
}

type Stored = { revision: string; checked: string[] };

export function storageKey(checklist: Pick<Checklist, "id">): string {
  return `salko-checklist:${checklist.id}`;
}

// Whatever the browser's storage holds: anything unreadable, from another
// revision, or naming lines that no longer exist counts as nothing ticked
export function parseChecked(raw: string | null, checklist: Checklist): Set<string> {
  if (!raw) return new Set();
  try {
    const stored = JSON.parse(raw) as Partial<Stored>;
    if (stored.revision !== checklist.revision || !Array.isArray(stored.checked)) return new Set();
    const known = new Set(
      [...checklist.normal, ...checklist.emergency].flatMap((phase) => itemIds(phase))
    );
    return new Set(stored.checked.filter((id): id is string => typeof id === "string" && known.has(id)));
  } catch {
    return new Set();
  }
}

export function serializeChecked(checked: ReadonlySet<string>, checklist: Checklist): string {
  const stored: Stored = { revision: checklist.revision, checked: [...checked] };
  return JSON.stringify(stored);
}

// One ticked or unticked line
export function toggled(checked: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(checked);
  if (!next.delete(id)) next.add(id);
  return next;
}

// Everything of one list (normal or emergency) unticked
export function clearedPhases(checked: ReadonlySet<string>, phases: ChecklistPhase[]): Set<string> {
  const next = new Set(checked);
  for (const phase of phases) for (const id of itemIds(phase)) next.delete(id);
  return next;
}
