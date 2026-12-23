import { exceptionCodeOf } from "@repo/sdk/electron-client";
import type { ExceptionCode } from "@repo/sdk/exception-codes";
import type { TerminalExit, TerminalHandle } from "@repo/sdk/terminal-channel";
import { create } from "zustand";

import {
  forgetTerminal,
  readTerminals,
  rememberTerminal,
} from "~/features/terminal/lib/terminal-ids";

const REFUSALS = [
  "TERMINAL.LIMIT_REACHED",
  "SCRIPT.LAUNCH_NOT_PASSED",
  "TASK.OFF",
  "SESSION.OFF",
  "SESSION.ALREADY_RUNNING",
  "SESSION.CONVERSATION_NOT_FOUND",
  "SESSION.RUNS_ONCE",
  "CLAUDE_CODE.MODEL_NOT_LISTED",
  "FLOW_START.NOT_TRUSTED",
] as const;

type Refusal = (typeof REFUSALS)[number];

export type TerminalEnding =
  | { kind: "exited"; exit: TerminalExit }
  | { kind: "lost" }
  | { kind: "refused"; code: Refusal | "unexpected" };

type TerminalEntry = { place: string } & (
  | { phase: "restoring" }
  | { phase: "running"; handle: TerminalHandle; unfollow: () => void }
);

type Start = () => Promise<TerminalHandle>;

type TerminalActions = {
  open(place: string, start: Start): Promise<void>;
  openIfNone(place: string, start: Start): Promise<void>;
  openWaiting(place: string, start: Start): Promise<void>;
  forgetEnding(place: string): void;
  restore(
    attach: (terminalId: string) => Promise<TerminalHandle>,
  ): Promise<void>;
};

type TerminalState = {
  terminals: ReadonlyMap<string, TerminalEntry>;
  opening: ReadonlySet<string>;
  endings: ReadonlyMap<string, TerminalEnding>;
  actions: TerminalActions;
};

const FORGOTTEN_BY_THE_HOST: ReadonlySet<ExceptionCode | null> =
  new Set<ExceptionCode | null>(["TERMINAL.GONE", "GENERIC.ARGUMENT_INVALID"]);

const useTerminalStore = create<TerminalState>()((set, get) => {
  const unfollow = (terminalId: string): void => {
    const entry = get().terminals.get(terminalId);
    if (entry?.phase === "running") {
      entry.unfollow();
    }
  };

  const drop = (terminalId: string): void => {
    unfollow(terminalId);
    set({ terminals: without(get().terminals, terminalId) });
    forgetTerminal(terminalId);
  };

  const endAt = (place: string, ending: TerminalEnding | undefined): void => {
    const endings = new Map(get().endings);
    if (ending === undefined) {
      endings.delete(place);
    } else {
      endings.set(place, ending);
    }
    set({ endings });
  };

  const openingAt = (place: string, opening: boolean): void => {
    const places = new Set(get().opening);
    if (opening) {
      places.add(place);
    } else {
      places.delete(place);
    }
    set({ opening: places });
  };

  const end = (handle: TerminalHandle, ending: TerminalEnding): void => {
    const { terminalId } = handle;
    const entry = get().terminals.get(terminalId);
    if (entry?.phase !== "running" || entry.handle !== handle) {
      return;
    }
    drop(terminalId);
    endAt(entry.place, ending);
    entry.handle.close().catch(() => undefined);
  };

  const track = (place: string, handle: TerminalHandle): void => {
    const { terminalId } = handle;
    const entry = get().terminals.get(terminalId);
    if (entry?.phase === "running" && entry.handle === handle) {
      return;
    }
    unfollow(terminalId);
    const stops: (() => void)[] = [];
    let following = true;
    const keep = (stop: () => void): void => {
      if (following) {
        stops.push(stop);
      } else {
        stop();
      }
    };
    set({
      terminals: new Map(get().terminals).set(terminalId, {
        place,
        phase: "running",
        handle,
        unfollow() {
          following = false;
          for (const stop of stops.splice(0)) {
            stop();
          }
        },
      }),
    });
    rememberTerminal(terminalId, place);
    keep(
      handle.onExit((exit) => {
        end(handle, { kind: "exited", exit });
      }),
    );
    keep(
      handle.onLost(() => {
        end(handle, { kind: "lost" });
      }),
    );
  };

  const reattach = async (
    [terminalId, { place }]: [string, TerminalEntry],
    attach: (terminalId: string) => Promise<TerminalHandle>,
  ): Promise<void> => {
    try {
      const handle = await attach(terminalId);
      if (get().terminals.get(terminalId)?.phase === "restoring") {
        handle.setVisible(false);
      }
      track(place, handle);
    } catch (error) {
      drop(terminalId);
      if (!FORGOTTEN_BY_THE_HOST.has(exceptionCodeOf(error))) {
        endAt(place, { kind: "lost" });
      }
    }
  };

  const launch = async ({
    place,
    start,
    keepsRunning,
  }: {
    place: string;
    start: Start;
    keepsRunning: boolean;
  }): Promise<void> => {
    openingAt(place, true);
    endAt(place, undefined);
    try {
      track(place, await start());
      openingAt(place, false);
    } catch (error) {
      openingAt(place, false);
      if (!keepsRunning || !alreadyRunning(error)) {
        endAt(place, refusalOf(error));
      }
    }
  };

  const open = (place: string, start: Start): Promise<void> =>
    launch({ place, start, keepsRunning: false });

  return {
    terminals: new Map(
      readTerminals().map(({ terminalId, place }) => [
        terminalId,
        { place, phase: "restoring" },
      ]),
    ),
    opening: new Set(),
    endings: new Map(),
    actions: {
      open,
      async openIfNone(place, start) {
        const state = get();
        const held =
          state.opening.has(place) ||
          leftByItself(state.endings.get(place)) ||
          [...state.terminals.values()].some((entry) => entry.place === place);
        if (!held) {
          await open(place, start);
        }
      },
      async openWaiting(place, start) {
        if (!get().opening.has(place)) {
          await launch({ place, start, keepsRunning: true });
        }
      },
      forgetEnding(place) {
        if (get().endings.has(place)) {
          endAt(place, undefined);
        }
      },
      async restore(attach) {
        const waiting = [...get().terminals].filter(
          ([, entry]) => entry.phase === "restoring",
        );
        await Promise.all(
          waiting.map(async (entry) => reattach(entry, attach)),
        );
      },
    },
  };
});

function without(
  terminals: ReadonlyMap<string, TerminalEntry>,
  terminalId: string,
): ReadonlyMap<string, TerminalEntry> {
  const next = new Map(terminals);
  next.delete(terminalId);
  return next;
}

function isRefusal(code: ExceptionCode | null): code is Refusal {
  return REFUSALS.some((refusal) => refusal === code);
}

function alreadyRunning(error: unknown): boolean {
  return exceptionCodeOf(error) === "SESSION.ALREADY_RUNNING";
}

function refusalOf(error: unknown): TerminalEnding {
  const code = exceptionCodeOf(error);
  return { kind: "refused", code: isRefusal(code) ? code : "unexpected" };
}

function firstRunning(
  terminals: ReadonlyMap<string, TerminalEntry>,
  place: string,
): string | undefined {
  for (const [terminalId, entry] of terminals) {
    if (entry.place === place && entry.phase === "running") {
      return terminalId;
    }
  }
  return undefined;
}

function anyRestoring(
  terminals: ReadonlyMap<string, TerminalEntry>,
  place: string,
): boolean {
  return [...terminals.values()].some(
    (entry) => entry.place === place && entry.phase === "restoring",
  );
}

export function useShownTerminalId(place: string): string | undefined {
  return useTerminalStore((state) => firstRunning(state.terminals, place));
}

export function useTerminalRestoring(place: string): boolean {
  return useTerminalStore((state) => anyRestoring(state.terminals, place));
}

export function useTerminalHandle(
  terminalId: string,
): TerminalHandle | undefined {
  return useTerminalStore((state) => {
    const entry = state.terminals.get(terminalId);
    return entry?.phase === "running" ? entry.handle : undefined;
  });
}

export function useTerminalOpening(place: string): boolean {
  return useTerminalStore((state) => state.opening.has(place));
}

export function useTerminalEnding(place: string): TerminalEnding | undefined {
  return useTerminalStore((state) => state.endings.get(place));
}

export function useTerminalActions(): TerminalActions {
  return useTerminalStore((state) => state.actions);
}

function leftByItself(ending: TerminalEnding | undefined): boolean {
  return ending?.kind === "exited" && ending.exit.signal === null;
}
