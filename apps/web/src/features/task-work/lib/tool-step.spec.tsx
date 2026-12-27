import type { ToolCall } from "@repo/sdk";
import { expect, it } from "vitest";

import { toolCall } from "~/__tests__/tools";
import {
  callOfStep,
  toolCommand,
  toolStepEnding,
  toolStepWord,
} from "~/features/task-work/lib/tool-step";

const BARE = { lines: [], stepFailure: null };

const AT = { runId: "run-1", seq: 2 };

function played(attempt: number, more: Partial<ToolCall> = {}): ToolCall {
  return toolCall({
    name: "stats",
    id: `call-${String(attempt)}`,
    caller: {
      kind: "flow",
      taskId: "task-1",
      runId: AT.runId,
      stepSeq: AT.seq,
      attempt,
      flow: "report",
    },
    ...more,
  });
}

it("writes the command of the call on one line, and quotes what a shell would split", () => {
  expect(
    toolCommand("reports/publish", {
      values: { client: ["nova"], tag: ["a", "b"], note: ["trail\nshoes"] },
      arguments: ["left over"],
    }),
  ).toBe(
    String.raw`verdikt tool run reports/publish --client nova --tag a --tag b --note "trail\nshoes" "left over"`,
  );
});

it("finds the call of the attempt asked for, and otherwise the one of the attempt under way", () => {
  const calls = [
    played(1),
    played(0),
    played(5, { caller: { kind: "person" } }),
  ];

  expect(callOfStep(calls, { ...AT, attempt: 0, current: 1 })?.id).toBe(
    "call-0",
  );
  expect(callOfStep(calls, { ...AT, attempt: null, current: 1 })?.id).toBe(
    "call-1",
  );
  expect(
    callOfStep(calls, { ...AT, seq: 3, attempt: null, current: 0 }),
  ).toBeNull();
});

it("does not take the call of the attempt before for the one that starts", () => {
  expect(
    callOfStep([played(0)], { ...AT, attempt: null, current: 1 }),
  ).toBeNull();
});

it.each([
  { more: {}, text: "Exited with code 0", tone: "muted", word: "exit 0" },
  {
    more: { status: "failed", exitCode: 3 },
    text: "Exited with code 3",
    tone: "error",
    word: "exit 3",
  },
  {
    more: { status: "failed", ending: "timeout", exitCode: null },
    text: "Stopped when it reached its time limit.",
    tone: "error",
    word: "timed out",
  },
  {
    more: { status: "failed", ending: "stopped", exitCode: null },
    text: "Stopped before it ended.",
    tone: "error",
    word: "stopped",
  },
  {
    more: { status: "failed", ending: "interrupted", exitCode: null },
    text: "Verdikt stopped while this step ran.",
    tone: "error",
    word: "interrupted",
  },
  {
    more: {
      status: "refused",
      ending: "refused",
      exitCode: null,
      failure: "You chose not to run it.",
    },
    text: "You chose not to run it.",
    tone: "error",
    word: "not run",
  },
] as const)("says how the call ended: $text", ({ more, ...said }) => {
  const call = toolCall({ name: "stats", ...more });

  expect(toolStepEnding(call, BARE)).toEqual({
    text: said.text,
    tone: said.tone,
    details: [],
  });
  expect(toolStepWord(call)).toBe(said.word);
});

it("adds why it failed under the exit code, unless its log already says it", () => {
  const call = toolCall({
    name: "stats",
    status: "failed",
    failure: "It gave no total.",
  });
  const line = { n: 0, stream: "err" as const, text: "It gave no total." };

  expect(toolStepEnding(call, BARE)?.details).toEqual(["It gave no total."]);
  expect(toolStepEnding(call, { ...BARE, lines: [line] })?.details).toEqual([]);
});

it("says why the step failed when its tool went well but did not give what the step declares", () => {
  const stepFailure = "It did not give url.";

  expect(
    toolStepEnding(toolCall({ name: "stats" }), { lines: [], stepFailure }),
  ).toEqual({
    text: "Exited with code 0",
    tone: "error",
    details: [stepFailure],
  });
});

it("says nothing of the end while the tool waits for an answer", () => {
  const call = toolCall({ name: "stats", status: "waiting", ending: null });

  expect(toolStepEnding(call, BARE)).toBeNull();
});
