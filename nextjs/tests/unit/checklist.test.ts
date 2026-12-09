import { describe, expect, test } from "bun:test";
import ohCon from "@/data/checklists/oh-con.json";
import {
  clearedPhases,
  firstOpenPhase,
  isItem,
  itemIds,
  lastTickedId,
  nextItemId,
  parseChecked,
  phaseProgress,
  serializeChecked,
  toggled,
  totalProgress,
  type Checklist,
} from "@/utilities/checklist";

const checklist = ohCon as unknown as Checklist;
const [first, second] = checklist.normal;

describe("OH-CON checklist data", () => {
  test("phase ids are unique and every line is a known kind", () => {
    const ids = [...checklist.normal, ...checklist.emergency].map((phase) => phase.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const phase of [...checklist.normal, ...checklist.emergency]) {
      expect(phase.entries.length).toBeGreaterThan(0);
      for (const entry of phase.entries) {
        const keys = Object.keys(entry).sort().join();
        expect(["divider", "heading", "item,response"]).toContain(keys);
        if (isItem(entry)) {
          expect(entry.item.trim()).not.toBe("");
          expect(entry.response.trim()).not.toBe("");
        }
      }
    }
  });

  test("has the phases and the item counts of the paper checklist", () => {
    expect(checklist.normal).toHaveLength(13);
    expect(checklist.emergency).toHaveLength(15);
    const count = (phases: Checklist["normal"]) =>
      phases.reduce((sum, phase) => sum + itemIds(phase).length, 0);
    expect(count(checklist.normal)).toBe(84);
    expect(count(checklist.emergency)).toBe(92);
    expect(checklist.speeds.rows).toHaveLength(12);
    expect(checklist.limits.rows).toHaveLength(4);
  });

  test("a draft says so", () => {
    expect(checklist.status).toBe("draft");
    expect(checklist.statusText).toContain("ei hyväksytty käyttöön");
  });
});

describe("ticks and progress", () => {
  test("ticking, progress and the next line", () => {
    const ids = itemIds(first);
    let checked: ReadonlySet<string> = new Set();
    expect(nextItemId(first, checked)).toBe(ids[0]);
    expect(firstOpenPhase(checklist.normal, checked)).toBe(first);

    checked = toggled(checked, ids[0]);
    expect(nextItemId(first, checked)).toBe(ids[1]);
    expect(phaseProgress(first, checked)).toEqual({ done: 1, total: ids.length, complete: false });

    for (const id of ids) if (!checked.has(id)) checked = toggled(checked, id);
    expect(phaseProgress(first, checked).complete).toBe(true);
    expect(nextItemId(first, checked)).toBeNull();
    expect(firstOpenPhase(checklist.normal, checked)).toBe(second);
    expect(totalProgress(checklist.normal, checked).done).toBe(ids.length);

    expect(toggled(checked, ids[0]).has(ids[0])).toBe(false);
  });

  test("undo finds the last ticked line of a phase", () => {
    const ids = itemIds(first);
    expect(lastTickedId(first, new Set())).toBeNull();
    expect(lastTickedId(first, new Set([ids[0], ids[2]]))).toBe(ids[2]);
    expect(lastTickedId(first, new Set([itemIds(second)[0]]))).toBeNull();
  });

  test("clearing one list leaves the other", () => {
    const normalId = itemIds(first)[0];
    const emergencyId = itemIds(checklist.emergency[0])[0];
    const checked = new Set([normalId, emergencyId]);
    expect([...clearedPhases(checked, checklist.normal)]).toEqual([emergencyId]);
  });
});

describe("saved ticks", () => {
  const id = itemIds(first)[0];

  test("come back as saved", () => {
    const raw = serializeChecked(new Set([id]), checklist);
    expect([...parseChecked(raw, checklist)]).toEqual([id]);
  });

  test("are dropped when the content has changed or the text is garbage", () => {
    const raw = serializeChecked(new Set([id]), checklist);
    expect(parseChecked(raw, { ...checklist, revision: "other" }).size).toBe(0);
    expect(parseChecked("{not json", checklist).size).toBe(0);
    expect(parseChecked(null, checklist).size).toBe(0);
    expect(parseChecked('{"revision":"2026-12-08","checked":"x"}', checklist).size).toBe(0);
  });

  test("lines that no longer exist are ignored", () => {
    const raw = JSON.stringify({ revision: checklist.revision, checked: [id, "gone:3", 7] });
    expect([...parseChecked(raw, checklist)]).toEqual([id]);
  });
});
