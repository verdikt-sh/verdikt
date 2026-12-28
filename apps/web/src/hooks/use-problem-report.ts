import type {
  Report,
  ReportedFailure,
  ReportSection,
  ReportType,
} from "@repo/sdk";
import { create } from "zustand";

export type ProblemReportStep = "closed" | "describe" | "review";

export type ReportEdit<T> = { renderedText: string; value: T };

export type ReportEdits = {
  title: ReportEdit<string> | null;
  type: ReportEdit<ReportType> | null;
  texts: Partial<Record<ReportSection["kind"], ReportEdit<string>>>;
};

type ProblemReportSubject = {
  anchor: DOMRect | null;
  failure: ReportedFailure | null;
  sessionId: string | null;
  screen: string;
  opener: HTMLElement | null;
};

type AskedReport = {
  questionId: string;
  report: Report;
  asker: string;
  own: Kept;
};

type ProblemReportActions = {
  review: (asked: {
    questionId: string;
    report: Report;
    asker: string;
    opener: HTMLElement | null;
    toSession: () => void;
  }) => void;
  open: (subject: ProblemReportSubject) => void;
  write: (words: string) => void;
  edit: (edits: Partial<ReportEdits>) => void;
  discardEdits: () => void;
  goTo: (step: ProblemReportStep) => void;
  startSending: () => boolean;
  refused: () => void;
  sent: () => void;
};

type ProblemReportState = ProblemReportSubject & {
  step: ProblemReportStep;
  words: string;
  wordsOfSubject: boolean;
  edits: ReportEdits;
  sending: boolean;
  opening: number;
  asked: AskedReport | null;
  toSession: (() => void) | null;
  actions: ProblemReportActions;
};

const NO_EDITS: ReportEdits = {
  title: null,
  type: null,
  texts: {},
};

type Kept = {
  words: string;
  wordsOfSubject: boolean;
  edits: ReportEdits;
};

const NOTHING_KEPT: Kept = {
  words: "",
  wordsOfSubject: false,
  edits: NO_EDITS,
};

const useProblemReportStore = create<ProblemReportState>()((set, get) => ({
  anchor: null,
  step: "closed",
  words: "",
  wordsOfSubject: false,
  edits: NO_EDITS,
  sending: false,
  failure: null,
  sessionId: null,
  screen: "",
  opener: null,
  opening: 0,
  asked: null,
  toSession: null,
  actions: {
    review: ({ opener, toSession, ...question }) => {
      set((state) => {
        if (state.sending) {
          return state;
        }
        const { words, wordsOfSubject, edits } = {
          ...state,
          ...state.asked?.own,
        };
        return {
          anchor: null,
          failure: null,
          sessionId: null,
          screen: "",
          opener,
          toSession,
          step: "review",
          words: wordsIn(question.report),
          wordsOfSubject: true,
          edits: NO_EDITS,
          opening: state.opening + 1,
          asked: { ...question, own: { words, wordsOfSubject, edits } },
        };
      });
    },
    open: (subject) => {
      set((state) => {
        const own = { ...state, ...state.asked?.own };
        return state.sending
          ? state
          : {
              ...subject,
              opener: state.step === "closed" ? subject.opener : state.opener,
              step: "describe",
              ...keptFor(subject, own),
              opening: state.opening + 1,
              asked: null,
              toSession: null,
            };
      });
    },
    write: (words) => {
      set(({ step, failure }) => ({
        words,
        wordsOfSubject: step === "review" || failure !== null,
      }));
    },
    edit: (edits) => {
      set((state) => ({ edits: { ...state.edits, ...edits } }));
    },
    discardEdits: () => {
      set({ edits: NO_EDITS });
    },
    goTo: (step) => {
      set((state) => {
        if (state.sending) {
          return state;
        }
        return state.asked === null
          ? { step, edits: withoutWords(state.edits) }
          : { step: "closed", ...state.asked.own, asked: null };
      });
    },
    startSending: () => {
      const { step, sending } = get();
      const starts = step === "review" && !sending;
      if (starts) set({ sending: true });
      return starts;
    },
    refused: () => {
      set({ sending: false });
    },
    sent: () => {
      set(({ asked }) => ({
        step: "closed",
        ...(asked?.own ?? NOTHING_KEPT),
        sending: false,
        asked: null,
      }));
    },
  },
}));

function wordsIn({ sections }: Report): string {
  return sections
    .flatMap(({ kind, text }) => (kind === "words" ? [text] : []))
    .join("\n\n");
}

function keptFor(
  { failure, sessionId }: ProblemReportSubject,
  state: ProblemReportState,
): Kept {
  const { words, wordsOfSubject, edits } = state;
  if (sessionId === state.sessionId && isSameFailure(failure, state.failure)) {
    return { words, wordsOfSubject, edits: withoutWords(edits) };
  }
  return {
    words: wordsOfSubject ? "" : words,
    wordsOfSubject: false,
    edits: NO_EDITS,
  };
}

function isSameFailure(
  one: ReportedFailure | null,
  other: ReportedFailure | null,
): boolean {
  return (
    one?.code === other?.code &&
    one?.requestId === other?.requestId &&
    one?.at === other?.at
  );
}

function withoutWords(edits: ReportEdits): ReportEdits {
  if (edits.texts.words === undefined) {
    return edits;
  }
  const { words: _, ...texts } = edits.texts;
  return { ...edits, texts };
}

export function useReportStep(): ProblemReportStep {
  return useProblemReportStore((state) => state.step);
}

export function useReportOpening(): number {
  return useProblemReportStore((state) => state.opening);
}

export function useAskedReport(): AskedReport | null {
  return useProblemReportStore((state) => state.asked);
}

export function useReportWords(): string {
  return useProblemReportStore((state) => state.words);
}

export function useReportEdits(): ReportEdits {
  return useProblemReportStore((state) => state.edits);
}

export function useReportIsEdited(): boolean {
  return useProblemReportStore(
    ({ edits: { title, type, texts } }) =>
      title !== null || type !== null || Object.keys(texts).length > 0,
  );
}

export function useReportSending(): boolean {
  return useProblemReportStore((state) => state.sending);
}

export function useReportOpener(): HTMLElement | null {
  return useProblemReportStore((state) => state.opener);
}

export function useReportSessionFocus(): (() => void) | null {
  return useProblemReportStore((state) => state.toSession);
}

export function useReportAnchor(): DOMRect | null {
  return useProblemReportStore((state) => state.anchor);
}

export function useReportedFailure(): ReportedFailure | null {
  return useProblemReportStore((state) => state.failure);
}

export function useReportedSession(): string | null {
  return useProblemReportStore((state) => state.sessionId);
}

export function useReportedScreen(): string {
  return useProblemReportStore((state) => state.screen);
}

export function useProblemReportActions(): ProblemReportActions {
  return useProblemReportStore((state) => state.actions);
}
