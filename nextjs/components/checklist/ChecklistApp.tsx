"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import {
  clearedPhases,
  firstOpenPhase,
  isItem,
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
  },
} as const;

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
  // The phase the user opened or closed by hand; undefined follows the
  // progress (normal list) or keeps everything closed (emergency list)
  const [manual, setManual] = useState<Partial<Record<"normal" | "emergency", string | null>>>({});
  const [confirmReset, setConfirmReset] = useState(false);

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

  const onToggle = (list: "normal" | "emergency", phase: ChecklistPhase, id: string) => {
    const next = toggled(checked, id);
    update(next);
    // A finished phase in the normal list hands over to the next one
    if (list === "normal" && phaseProgress(phase, next).complete) {
      setManual((m) => ({ ...m, normal: undefined }));
    }
  };

  const onHeader = (list: "normal" | "emergency", phaseId: string, isOpen: boolean) =>
    setManual((m) => ({ ...m, [list]: isOpen ? null : phaseId }));

  const phases = tab === "emergency" ? checklist.emergency : checklist.normal;
  const progress = totalProgress(phases, checked);
  const current = tab === "normal" ? firstOpenPhase(checklist.normal, checked) : null;

  const openId = (list: "normal" | "emergency") =>
    manual[list] !== undefined ? manual[list] : list === "normal" ? current?.id ?? null : null;

  const tabs: { id: Tab; label: string }[] = [
    { id: "normal", label: "Normaali" },
    { id: "emergency", label: "Hätä" },
    { id: "reference", label: "Nopeudet" },
  ];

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
                setConfirmReset(false);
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
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-3 pb-10">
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
                  {table.note && <p className={`px-4 py-3 text-sm border-t ${t.divider} ${t.muted}`}>{table.note}</p>}
                </section>
              ))}
            </>
          ) : (
            <>
              <div className={`flex items-center gap-3 text-sm ${t.muted}`}>
                <span>
                  {progress.done} / {progress.total}
                </span>
                <div
                  role="progressbar"
                  aria-label="Tehty"
                  aria-valuemin={0}
                  aria-valuemax={progress.total}
                  aria-valuenow={progress.done}
                  className="flex-1 h-2 rounded-full bg-black/20 overflow-hidden"
                >
                  <div
                    className={`h-full ${tab === "emergency" ? "bg-sred" : "bg-sbluel"}`}
                    style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!confirmReset) return setConfirmReset(true);
                    update(clearedPhases(checked, phases));
                    setManual((m) => ({ ...m, [tab]: undefined }));
                    setConfirmReset(false);
                  }}
                  className={`min-h-11 px-3 rounded-lg ${
                    confirmReset ? "bg-sred-dark text-swhite font-semibold" : t.button
                  }`}
                >
                  {confirmReset ? "Vahvista nollaus" : "Nollaa"}
                </button>
              </div>

              {tab === "normal" && !current && (
                <p role="status" className="rounded-lg bg-sbluel-dark text-swhite px-4 py-3 font-semibold">
                  Kaikki kohdat tehty.
                </p>
              )}

              {phases.map((phase) => (
                <PhaseCard
                  key={phase.id}
                  phase={phase}
                  list={tab as "normal" | "emergency"}
                  checked={checked}
                  open={openId(tab as "normal" | "emergency") === phase.id}
                  theme={t}
                  onHeader={onHeader}
                  onToggle={onToggle}
                />
              ))}
            </>
          )}

          <p className={`pt-2 text-xs ${t.muted}`}>
            {checklist.statusText}. {checklist.source}
          </p>
        </div>
      </div>
    </div>
  );
}

function PhaseCard({
  phase,
  list,
  checked,
  open,
  theme: t,
  onHeader,
  onToggle,
}: {
  phase: ChecklistPhase;
  list: "normal" | "emergency";
  checked: ReadonlySet<string>;
  open: boolean;
  theme: (typeof themes)[Theme];
  onHeader: (list: "normal" | "emergency", phaseId: string, isOpen: boolean) => void;
  onToggle: (list: "normal" | "emergency", phase: ChecklistPhase, id: string) => void;
}) {
  const { done, total, complete } = phaseProgress(phase, checked);
  const next = nextItemId(phase, checked);
  const emergency = list === "emergency";

  return (
    <section className={`rounded-lg border overflow-hidden ${t.card}`}>
      <h2>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => onHeader(list, phase.id, open)}
          className={`w-full min-h-14 px-4 flex items-center justify-between gap-3 text-left font-bold tracking-wide text-swhite ${
            emergency ? "bg-sred-dark" : "bg-sblue"
          }`}
        >
          <span>{phase.title}</span>
          <span className="shrink-0 text-sm font-semibold" aria-label={`${done} / ${total}`}>
            {complete ? "✓" : `${done}/${total}`}
          </span>
        </button>
      </h2>
      {open && (
        <ul>
          {phase.entries.map((entry, index) => {
            if (!isItem(entry)) {
              const label = "divider" in entry ? entry.divider : entry.heading;
              return (
                <li
                  key={index}
                  className={`px-4 py-2 border-t text-center font-bold ${t.divider} ${
                    "divider" in entry ? "tracking-widest" : "text-left"
                  }`}
                >
                  {"divider" in entry ? `— ${label} —` : label}
                </li>
              );
            }
            const id = `${phase.id}:${index}`;
            const on = checked.has(id);
            return (
              <li key={index} className={`border-t ${t.divider}`}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => onToggle(list, phase, id)}
                  className={`w-full min-h-14 px-4 py-2 flex items-center gap-3 text-left ${
                    id === next ? (emergency ? "ring-2 ring-inset ring-sred" : "ring-2 ring-inset ring-sbluel") : ""
                  } ${on ? t.done : ""}`}
                >
                  <span
                    aria-hidden="true"
                    className={`shrink-0 size-7 rounded-md border-2 flex items-center justify-center text-lg leading-none ${
                      on ? "bg-success-green border-success-green text-black" : "border-current opacity-60"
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
      )}
    </section>
  );
}
