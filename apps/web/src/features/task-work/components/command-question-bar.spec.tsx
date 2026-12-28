import type { CommandQuestion } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { CommandQuestionBar } from "~/features/task-work/components/command-question-bar";
import { useCommandQuestionActions } from "~/hooks/use-command-questions";
import { showTerminalOf } from "~/lib/terminal-focus";

const host = vi.hoisted(() => ({
  answer: vi.fn<(input: unknown) => Promise<unknown>>(),
  notify: vi.fn<(code: string, values?: unknown) => void>(),
  press: (_id: string): void => undefined,
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return {
    ...fakeHost({
      commandQuestion: { answer: (input: unknown) => host.answer(input) },
    } as never),
    onShortcut: (listener: (fired: { id: string; index: number }) => void) => {
      host.press = (id) => {
        listener({ id, index: 0 });
      };
      return () => undefined;
    },
  };
});

const TASK = "0190a4c0-0000-7000-8000-000000000001";
const SESSION = "0190a4c0-0000-7000-9000-000000000001";
const OTHER_SESSION = "0190a4c0-0000-7000-9000-000000000002";
const FIRST = "0190a4c0-0000-7000-a000-000000000001";
const SECOND = "0190a4c0-0000-7000-a000-000000000002";

const SCRIPT = {
  role: "flow",
  level: "project",
  root: "/repo",
  script: "test.sh",
  reason: "new",
  fingerprint: "abc",
  content: "echo hi\n",
  diff: null,
} as const;

const SECRET = { label: "Value of API_KEY", atLeast: 8 };

let store: ReturnType<typeof useCommandQuestionActions>;

function question(over: Partial<CommandQuestion> = {}): CommandQuestion {
  return {
    id: FIRST,
    owner: { kind: "session", taskId: TASK, sessionId: SESSION },
    asker: "Claude",
    action: "delete the document",
    subjects: ['"notes.md"'],
    details: [],
    cannotUndo: true,
    lasting: null,
    shown: null,
    hidden: null,
    askedAt: "2026-11-16T10:00:00.000Z",
    ...over,
  };
}

function Bar() {
  store = useCommandQuestionActions();
  return <CommandQuestionBar place={{ kind: "session", sessionId: SESSION }} />;
}

function open(...questions: CommandQuestion[]) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Bar />
    </QueryClientProvider>,
  );
  asked(...questions);
}

function asked(...questions: CommandQuestion[]) {
  act(() => {
    store.replace(questions);
    vi.advanceTimersByTime(0);
  });
  act(() => {
    vi.advanceTimersByTime(1000);
  });
}

async function press(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
  await act(() => vi.advanceTimersByTimeAsync(0));
}

beforeEach(() => {
  vi.useFakeTimers();
  host.answer.mockReset().mockResolvedValue({ outcome: "done", message: null });
  host.notify.mockReset();
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
});

afterEach(() => {
  act(() => {
    store.replace([]);
  });
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("says who wants to do what, and sends the yes once", async () => {
  open(question());

  expect(screen.getByRole("alert")).toHaveTextContent(
    'Claude wants to delete the document "notes.md". This can\'t be undone.',
  );
  await press("Allow");

  expect(host.answer).toHaveBeenCalledExactlyOnceWith({
    questionId: FIRST,
    allowed: true,
    hidden: null,
    settled: false,
    published: null,
  });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("says no, then shows the next question, which a second click cannot answer at once", async () => {
  open(question(), question({ id: SECOND, subjects: ['"plan.md"'] }));

  await press("Deny");

  expect(host.answer).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ questionId: FIRST, allowed: false }),
  );
  expect(screen.getByRole("alert")).toHaveTextContent('"plan.md"');
  expect(screen.getByRole("button", { name: "Allow" })).toBeDisabled();
  act(() => {
    vi.advanceTimersByTime(1000);
  });
  expect(screen.getByRole("button", { name: "Allow" })).toBeEnabled();
});

it("leaves alone the question of another session", () => {
  open(
    question({
      owner: { kind: "session", taskId: TASK, sessionId: OTHER_SESSION },
    }),
  );

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("shows the question again when the answer could not be sent", async () => {
  host.answer.mockRejectedValue(new Error("no host"));
  open(question());

  await press("Allow");

  expect(screen.getByRole("alert")).toHaveTextContent("notes.md");
  expect(host.notify).toHaveBeenCalledTimes(1);
});

it("says what was allowed and failed", async () => {
  host.answer.mockResolvedValue({ outcome: "failed", message: "Disk full" });
  open(question());

  await press("Allow");

  expect(host.notify).toHaveBeenCalledExactlyOnceWith(
    "COMMAND_QUESTION.FAILED",
    { cause: "Disk full" },
  );
});

it("shows the scripts before they are trusted", async () => {
  open(
    question({
      action: "trust the scripts of the flow",
      subjects: ['"ship"'],
      cannotUndo: false,
      shown: {
        kind: "scripts",
        questions: [SCRIPT],
        tools: [],
        covered: [],
        flowTrusts: [],
        test: false,
      },
    }),
  );

  expect(
    screen.queryByRole("button", { name: "Allow" }),
  ).not.toBeInTheDocument();
  await press("Review");
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "Trust the script of this flow?",
  );
  expect(host.answer).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: /^Trust/u }));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(host.answer).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ allowed: true, settled: false }),
  );
});

it("says what the scripts run with, and shows what was held by none", async () => {
  open(
    question({
      cannotUndo: false,
      details: ["Permission: full-access", "Scripts: test.sh"],
      shown: {
        kind: "scripts",
        questions: [SCRIPT],
        tools: [],
        covered: [],
        flowTrusts: [],
        test: false,
      },
    }),
  );
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Permission: full-access. Scripts: test.sh.",
  );

  asked(
    question({
      id: SECOND,
      shown: { kind: "text", text: "It was held for: model", about: "scripts" },
    }),
  );
  await press("Review");
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "It was held for: model",
  );
});

it("shows what a step goes on with, and keeps the question when it is closed", async () => {
  open(
    question({
      shown: { kind: "text", text: "git push\norigin", about: "step" },
    }),
  );

  await press("Review");
  expect(screen.getByRole("dialog")).toHaveTextContent("git push");
  expect(screen.getByRole("dialog")).toHaveTextContent("what the step goes on");
  await press("Cancel");

  expect(host.answer).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toBeInTheDocument();
});

it("speaks of no step for the details of another question", async () => {
  open(
    question({
      shown: {
        kind: "text",
        text: "Organization: Northwind\nIts members see it.",
        about: "details",
      },
    }),
  );

  await press("Review");

  expect(screen.getByRole("dialog")).not.toHaveTextContent(/step|goes on/u);
  expect(screen.getByRole("region", { name: "Details" })).toHaveTextContent(
    "Organization: Northwind",
  );
});

it("says what lasts instead of that nothing can be undone", () => {
  open(question({ lasting: "What they read stays with them." }));

  expect(screen.getByRole("alert")).toHaveTextContent(
    "What they read stays with them.",
  );
  expect(screen.getByRole("alert")).not.toHaveTextContent("undone");
});

it("gives the focus back to the terminal once answered, in the bar or in the window", async () => {
  const focus = vi.fn();
  const leave = showTerminalOf(SESSION, focus);
  open(question(), question({ id: SECOND, hidden: SECRET }));

  await press("Deny");
  expect(focus).toHaveBeenCalledTimes(1);

  act(() => {
    vi.advanceTimersByTime(1000);
  });
  screen.getByRole("button", { name: "Review" }).focus();
  await press("Review");
  await press("Cancel");
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(focus).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Review" })).toHaveFocus();

  await press("Review");
  fireEvent.change(screen.getByLabelText("Value of API_KEY"), {
    target: { value: "s3cret-value" },
  });
  fireEvent.click(screen.getByRole("button", { name: /^Allow/u }));
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(focus).toHaveBeenCalledTimes(2);
  leave();
});

it("keeps the window open while the value is too short", async () => {
  open(question({ hidden: SECRET }));

  await press("Review");
  fireEvent.change(screen.getByLabelText("Value of API_KEY"), {
    target: { value: "s3cret" },
  });
  fireEvent.click(screen.getByRole("button", { name: /^Allow/u }));
  await act(() => vi.advanceTimersByTimeAsync(0));

  expect(host.answer).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "At least 8 characters.",
  );
});

it("gives the focus back to the terminal when it is answered elsewhere", async () => {
  const focus = vi.fn();
  const leave = showTerminalOf(SESSION, focus);
  open(question());

  screen.getByRole("button", { name: "Allow" }).focus();
  asked();
  await act(() => vi.advanceTimersByTimeAsync(0));

  expect(focus).toHaveBeenCalledTimes(1);
  leave();
});

it("is reached from the keyboard", () => {
  open(question());

  act(() => {
    host.press("answer-question");
  });

  expect(screen.getByRole("button", { name: "Deny" })).toHaveFocus();
});

it("takes the hidden value from the person", async () => {
  open(question({ hidden: SECRET }));

  await press("Review");
  fireEvent.change(screen.getByLabelText("Value of API_KEY"), {
    target: { value: "s3cret-value" },
  });
  fireEvent.click(screen.getByRole("button", { name: /^Allow/u }));
  await act(() => vi.advanceTimersByTimeAsync(0));

  expect(host.answer).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ allowed: true, hidden: "s3cret-value" }),
  );
});
