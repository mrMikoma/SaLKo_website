"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLocalStorage } from "@/hooks/useLocalStorage";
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
  storageKey,
  toggled,
  totalProgress,
  type Checklist,
  type ChecklistPhase,
} from "@/utilities/checklist";
import { prepareOffline, type OfflineState } from "./offlineCache";

type Tab = "normal" | "emergency" | "reference";
type List = "normal" | "emergency";
type Theme = "dark" | "light";

const themes = {
  dark: {
    page: "bg-sblack text-swhite",
    bar: "bg-sblued/60 border-white/10",
    card: "bg-white/5 border-white/10",
    divider: "border-white/10",
    muted: "text-swhite/75",
    button: "bg-white/10 hover:bg-white/20 text-swhite",
    tabIdle: "text-swhite/80 hover:bg-white/10",
    tabOn: "bg-sblue text-swhite",
    done: "text-swhite/55",
    dock: "bg-sblued border-white/15",
  },
  light: {
    page: "bg-swhite text-sblack",
    bar: "bg-white border-gray-300",
    card: "bg-white border-gray-300",
    divider: "border-gray-200",
    muted: "text-gray-700",
    button: "bg-gray-200 hover:bg-gray-300 text-sblack",
    tabIdle: "text-gray-700 hover:bg-gray-100",
    tabOn: "bg-sblue text-swhite",
    done: "text-gray-500",
    dock: "bg-white border-gray-300",
  },
} as const;
type Styles = (typeof themes)[Theme];

const subscribeOnline = (callback: () => void) => {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
};

const noSubscribe = () => () => {};

export default function ChecklistApp({ checklist }: { checklist: Checklist }) {
  const [rawChecked, saveChecked] = useLocalStorage(storageKey(checklist));
  const [rawTheme, saveTheme] = useLocalStorage("salko-checklist:theme");
  const checked = useMemo(() => parseChecked(rawChecked, checklist), [rawChecked, checklist]);
  const theme: Theme = rawTheme === "light" ? "light" : "dark";
  const t = themes[theme];

  const [tab, setTab] = useState<Tab>("normal");
  // The phase the user went to by hand. In the normal list, undefined follows
  // the progress: the first phase with something left. In the emergency list,
  // null shows the list of emergencies.
  const [chosen, setChosen] = useState<Record<List, string | null | undefined>>({
    normal: undefined,
    emergency: null,
  });
  // The list of all phases of the normal list, to jump around in
  const [jumping, setJumping] = useState(false);

  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true
  );
  const [offlineState, setOfflineState] = useState<OfflineState>("preparing");
  useEffect(() => {
    let alive = true;
    prepareOffline().then((state) => {
      if (alive) setOfflineState(state);
    });
    return () => {
      alive = false;
    };
  }, []);

  const wakeSupported = useSyncExternalStore(
    noSubscribe,
    () => "wakeLock" in navigator,
    () => false
  );
  const [wake, setWake] = useState(false);
  const lock = useRef<WakeLockSentinel | null>(null);
  useEffect(() => {
    if (!wake) return;
    let alive = true;
    const request = async () => {
      try {
        const sentinel = await navigator.wakeLock.request("screen");
        if (alive) lock.current = sentinel;
        else await sentinel.release();
      } catch {
        // refused, e.g. battery saver: the screen then sleeps as usual
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void request();
    };
    void request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisible);
      void lock.current?.release();
      lock.current = null;
    };
  }, [wake]);

  const update = (next: ReadonlySet<string>) => saveChecked(serializeChecked(next, checklist));

  const list: List = tab === "emergency" ? "emergency" : "normal";
  const phases = checklist[list];
  const current = firstOpenPhase(checklist.normal, checked);
  const chosenId = chosen[list];
  const shownId = list === "normal" && chosenId === undefined ? current?.id ?? null : chosenId ?? null;
  const shown = phases.find((phase) => phase.id === shownId) ?? null;
  const shownIndex = shown ? phases.indexOf(shown) : -1;
  const progress = totalProgress(phases, checked);
  const nextId = shown ? nextItemId(shown, checked) : null;
  const undoId = shown ? lastTickedId(shown, checked) : null;

  const choose = (target: string | null | undefined) => {
    setChosen((c) => ({ ...c, [list]: target }));
    setJumping(false);
  };

  // Ticks or unticks one line. Finishing a phase of the normal list moves on
  // to the next one.
  const toggle = (phase: ChecklistPhase, id: string) => {
    const next = toggled(checked, id);
    update(next);
    if (list === "normal" && phaseProgress(phase, next).complete) {
      setChosen((c) => ({ ...c, normal: undefined }));
    }
  };

  // Keeps the next line in view; a phase's first line shows the phase's top
  const scroller = useRef<HTMLDivElement>(null);
  const nextRow = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!shown || !scroller.current) return;
    if (nextId === itemIds(shown)[0]) scroller.current.scrollTo({ top: 0 });
    else nextRow.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [shown, nextId, tab]);

  const tabs: { id: Tab; label: string }[] = [
    { id: "normal", label: "Normaali" },
    { id: "emergency", label: "Hätä" },
    { id: "reference", label: "Nopeudet" },
  ];

  const allDone = list === "normal" && !current;
  const showDock = tab !== "reference" && !jumping && shown !== null;

  return (
    <div className={`fixed inset-0 z-[60] flex flex-col font-finlandica ${t.page}`}>
      <header className={`shrink-0 border-b ${t.bar}`}>
        <div className="flex items-center gap-2 px-3 pt-2 pb-1">
          <Link
            href="/"
            className={`min-h-11 px-3 rounded-lg inline-flex items-center text-sm ${t.button}`}
          >
            ← Sivustolle
          </Link>
          <h1 className="flex-1 text-center text-lg font-bold truncate">{checklist.title}</h1>
          {wakeSupported && (
            <button
              type="button"
              aria-pressed={wake}
              onClick={() => setWake((on) => !on)}
              className={`min-h-11 px-3 rounded-lg text-sm ${wake ? "bg-sbluel-dark text-swhite" : t.button}`}
            >
              Näyttö päällä
            </button>
          )}
          <button
            type="button"
            onClick={() => saveTheme(theme === "dark" ? "light" : "dark")}
            className={`min-h-11 px-3 rounded-lg text-sm ${t.button}`}
          >
            {theme === "dark" ? "Päivä" : "Yö"}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-2 text-xs">
          {checklist.status === "draft" && (
            <span className="rounded bg-amber-300 text-black px-2 py-0.5 font-semibold">
              {checklist.statusText}
            </span>
          )}
          <span role="status" className={t.muted}>
            {!online
              ? "Ei verkkoyhteyttä – toimii silti"
              : offlineState === "ready"
                ? "Valmis offline-käyttöön ✓"
                : offlineState === "preparing"
                  ? "Valmistellaan offline-käyttöä…"
                  : offlineState === "failed"
                    ? "Offline-tallennus epäonnistui"
                    : "Selain ei tue offline-käyttöä"}
          </span>
        </div>
        <nav className="flex gap-2 px-3 pb-2" aria-label="Lista">
          {tabs.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? "page" : undefined}
              onClick={() => {
                setTab(id);
                setJumping(false);
              }}
              className={`flex-1 min-h-12 rounded-lg font-semibold ${
                id === "emergency"
                  ? tab === id
                    ? "bg-sred-dark text-swhite"
                    : "border-2 border-sred-dark text-sred font-bold"
                  : tab === id
                    ? t.tabOn
                    : t.tabIdle
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
        {tab !== "reference" && (
          <div
            role="progressbar"
            aria-label="Tehty"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.done}
            className="h-1.5 bg-black/25"
          >
            <div
              className={`h-full transition-[width] ${tab === "emergency" ? "bg-sred" : "bg-sbluel"}`}
              style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }}
            />
          </div>
        )}
      </header>

      <div ref={scroller} className="flex-1 overflow-y-auto overscroll-contain px-3 py-3">
        <div className="max-w-2xl mx-auto space-y-3">
          {tab === "reference" ? (
            <>
              {[checklist.speeds, checklist.limits].map((table) => (
                <section key={table.title} className={`rounded-lg border overflow-hidden ${t.card}`}>
                  <h2 className="px-4 py-2 font-bold tracking-wide bg-black text-swhite">
                    {table.title}
                  </h2>
                  <dl>
                    {table.rows.map(([label, value]) => (
                      <div
                        key={label}
                        className={`flex justify-between gap-4 px-4 py-3 border-t first:border-t-0 ${t.divider}`}
                      >
                        <dt>{label}</dt>
                        <dd className="font-bold text-right">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  {table.note && (
                    <p className={`px-4 py-3 text-sm border-t ${t.divider} ${t.muted}`}>{table.note}</p>
                  )}
                </section>
              ))}
            </>
          ) : jumping || (!shown && !allDone) ? (
            <PhaseList
              phases={phases}
              checked={checked}
              emergency={list === "emergency"}
              currentId={list === "normal" ? current?.id : undefined}
              theme={t}
              onPick={(id) => choose(id)}
              onReset={() => {
                update(clearedPhases(checked, phases));
                setChosen((c) => ({ ...c, [list]: list === "normal" ? undefined : null }));
                setJumping(false);
              }}
              onClose={shown || allDone ? () => setJumping(false) : undefined}
            />
          ) : allDone ? (
            <div className="pt-6 space-y-4 text-center">
              <p role="status" className="rounded-lg bg-sbluel-dark text-swhite px-4 py-5 text-xl font-bold">
                ✓ Kaikki kohdat tehty
              </p>
              <ResetButton
                label="Aloita alusta"
                theme={t}
                onReset={() => {
                  update(clearedPhases(checked, phases));
                  setChosen((c) => ({ ...c, normal: undefined }));
                }}
              />
              <button
                type="button"
                onClick={() => setJumping(true)}
                className={`block w-full min-h-12 rounded-lg ${t.button}`}
              >
                Kaikki vaiheet
              </button>
            </div>
          ) : (
            shown && (
              <PhaseView
                phase={shown}
                index={shownIndex}
                count={phases.length}
                emergency={list === "emergency"}
                checked={checked}
                nextId={nextId}
                nextRow={nextRow}
                theme={t}
                onToggle={(id) => toggle(shown, id)}
                onPrev={() => choose(phases[shownIndex - 1]?.id)}
                onNext={() => choose(phases[shownIndex + 1]?.id)}
                onJump={() => setJumping(true)}
              />
            )
          )}

          <p className={`pt-2 pb-2 text-xs ${t.muted}`}>
            {checklist.statusText}. {checklist.source}
          </p>
        </div>
      </div>

      {showDock && shown && (
        <div className={`shrink-0 border-t px-3 pt-2 pb-3 ${t.dock}`}>
          <div className="max-w-2xl mx-auto flex gap-2">
            <button
              type="button"
              aria-label="Kumoa edellinen"
              disabled={!undoId}
              onClick={() => undoId && toggle(shown, undoId)}
              className={`shrink-0 w-16 min-h-16 rounded-xl text-2xl disabled:opacity-30 ${t.button}`}
            >
              ↶
            </button>
            {nextId ? (
              <button
                type="button"
                aria-label={`Kuittaa seuraava: ${itemText(shown, nextId)}`}
                onClick={() => toggle(shown, nextId)}
                className={`flex-1 min-h-16 rounded-xl px-4 flex items-center justify-between gap-3 text-left text-swhite active:brightness-90 ${
                  list === "emergency" ? "bg-sred-dark" : "bg-sblue"
                }`}
              >
                <span className="text-lg font-semibold">✓ {itemText(shown, nextId)}</span>
                <span className="text-lg font-bold text-right">{responseText(shown, nextId)}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => (list === "emergency" ? choose(null) : choose(undefined))}
                className="flex-1 min-h-16 rounded-xl px-4 bg-sbluel-dark text-swhite text-lg font-bold"
              >
                {list === "emergency" ? "✓ Valmis – takaisin hätätilanteisiin" : "✓ Valmis – seuraava vaihe"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function itemAt(phase: ChecklistPhase, id: string) {
  const entry = phase.entries[Number(id.split(":")[1])];
  return entry && isItem(entry) ? entry : null;
}
const itemText = (phase: ChecklistPhase, id: string) => itemAt(phase, id)?.item ?? "";
const responseText = (phase: ChecklistPhase, id: string) => itemAt(phase, id)?.response ?? "";

// A button that needs a second tap, so one slip doesn't wipe the ticks
function ResetButton({ label, theme: t, onReset }: { label: string; theme: Styles; onReset: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <button
      type="button"
      onClick={() => (confirm ? onReset() : setConfirm(true))}
      className={`block w-full min-h-12 rounded-lg ${
        confirm ? "bg-sred-dark text-swhite font-semibold" : t.button
      }`}
    >
      {confirm ? "Vahvista nollaus" : label}
    </button>
  );
}

// All phases in a list, to pick one: the emergencies, or a jump in the normal list
function PhaseList({
  phases,
  checked,
  emergency,
  currentId,
  theme: t,
  onPick,
  onReset,
  onClose,
}: {
  phases: ChecklistPhase[];
  checked: ReadonlySet<string>;
  emergency: boolean;
  currentId?: string;
  theme: Styles;
  onPick: (id: string) => void;
  onReset: () => void;
  onClose?: () => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <h2 className="flex-1 self-center font-bold">
          {emergency ? "Valitse hätätilanne" : "Kaikki vaiheet"}
        </h2>
        {onClose && (
          <button type="button" onClick={onClose} className={`min-h-11 px-4 rounded-lg ${t.button}`}>
            Sulje
          </button>
        )}
      </div>
      <ul className="space-y-2">
        {phases.map((phase) => {
          const { done, total, complete } = phaseProgress(phase, checked);
          return (
            <li key={phase.id}>
              <button
                type="button"
                onClick={() => onPick(phase.id)}
                className={`w-full min-h-14 px-4 rounded-lg flex items-center justify-between gap-3 text-left font-bold tracking-wide text-swhite ${
                  emergency ? "bg-sred-dark" : complete ? "bg-sblue/60" : "bg-sblue"
                } ${phase.id === currentId ? "ring-2 ring-offset-2 ring-sbluel ring-offset-transparent" : ""}`}
              >
                <span>{phase.title}</span>
                <span className="shrink-0 text-sm font-semibold" aria-label={`${done} / ${total}`}>
                  {complete ? "✓" : `${done}/${total}`}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <ResetButton label="Nollaa tämä lista" theme={t} onReset={onReset} />
    </div>
  );
}

function PhaseView({
  phase,
  index,
  count,
  emergency,
  checked,
  nextId,
  nextRow,
  theme: t,
  onToggle,
  onPrev,
  onNext,
  onJump,
}: {
  phase: ChecklistPhase;
  index: number;
  count: number;
  emergency: boolean;
  checked: ReadonlySet<string>;
  nextId: string | null;
  nextRow: React.RefObject<HTMLLIElement | null>;
  theme: Styles;
  onToggle: (id: string) => void;
  onPrev: () => void;
  onNext: () => void;
  onJump: () => void;
}) {
  const { done, total, complete } = phaseProgress(phase, checked);
  const nav = `shrink-0 w-14 min-h-14 rounded-lg text-2xl text-swhite disabled:opacity-30 ${
    emergency ? "bg-sred-dark" : "bg-sblue"
  }`;

  return (
    <section className="space-y-3">
      <div className="flex gap-2">
        {!emergency && (
          <button type="button" aria-label="Edellinen vaihe" disabled={index === 0} onClick={onPrev} className={nav}>
            ‹
          </button>
        )}
        <h2 className="flex-1 min-w-0">
          <button
            type="button"
            onClick={onJump}
            aria-label={`${phase.title}, ${emergency ? "kaikki hätätilanteet" : "kaikki vaiheet"}`}
            className={`w-full min-h-14 px-3 rounded-lg text-swhite text-center font-bold tracking-wide ${
              emergency ? "bg-sred-dark" : "bg-sblue"
            }`}
          >
            <span className="block truncate">{phase.title}</span>
            <span className="block text-xs font-semibold opacity-90">
              {emergency ? "" : `${index + 1}/${count} · `}
              {complete ? "✓ valmis" : `${done}/${total}`} · valitse ▾
            </span>
          </button>
        </h2>
        {!emergency && (
          <button
            type="button"
            aria-label="Seuraava vaihe"
            disabled={index === count - 1}
            onClick={onNext}
            className={nav}
          >
            ›
          </button>
        )}
      </div>

      <ul className={`rounded-lg border overflow-hidden ${t.card}`}>
        {phase.entries.map((entry, i) => {
          if (!isItem(entry)) {
            const isDivider = "divider" in entry;
            return (
              <li
                key={i}
                className={`px-4 py-2 border-t first:border-t-0 font-bold ${t.divider} ${
                  isDivider ? "text-center tracking-widest" : ""
                }`}
              >
                {isDivider ? `— ${entry.divider} —` : entry.heading}
              </li>
            );
          }
          const id = `${phase.id}:${i}`;
          const on = checked.has(id);
          const isNext = id === nextId;
          return (
            <li
              key={i}
              ref={isNext ? nextRow : undefined}
              className={`border-t first:border-t-0 ${t.divider}`}
            >
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onToggle(id)}
                className={`w-full px-4 flex items-center gap-3 text-left ${
                  on ? `min-h-11 py-1 text-base ${t.done}` : "min-h-16 py-2 text-lg"
                } ${
                  isNext
                    ? emergency
                      ? "ring-4 ring-inset ring-sred font-semibold"
                      : "ring-4 ring-inset ring-sbluel font-semibold"
                    : ""
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`shrink-0 rounded-md border-2 flex items-center justify-center leading-none ${
                    on
                      ? "size-6 text-base bg-success-green border-success-green text-black"
                      : "size-8 text-xl border-current opacity-60"
                  }`}
                >
                  {on ? "✓" : ""}
                </span>
                <span className={`flex-1 ${on ? "line-through" : ""}`}>{entry.item}</span>
                <span className="font-bold text-right max-w-[45%]">{entry.response}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
