import { expect, it } from "vitest";

import { toolCall } from "~/__tests__/tools";
import {
  callerName,
  callSeconds,
  callStateOf,
  resultJson,
} from "~/features/tools/lib/tool-call-text";

const AGENT = { kind: "agent", taskId: "one", sessionId: "two" } as const;

const FLOW = {
  kind: "flow",
  taskId: "one",
  runId: "run",
  stepSeq: 1,
  attempt: 0,
} as const;

it("tells a run someone stopped from one that failed", () => {
  const call = toolCall({ name: "count", status: "failed" });
  expect(callStateOf(call)).toBe("failed");
  expect(callStateOf({ ...call, ending: "stopped" })).toBe("stopped");
  expect(callStateOf({ ...call, status: "waiting", ending: null })).toBe(
    "running",
  );
});

it("says how long a run took once it ended", () => {
  const startedAt = "2026-12-01T10:00:00.000Z";
  expect(callSeconds({ startedAt, endedAt: null })).toBeNull();
  expect(callSeconds({ startedAt, endedAt: "2026-12-01T10:00:01.500Z" })).toBe(
    1.5,
  );
});

it("copies a result as the JSON the script printed", () => {
  expect(
    JSON.parse(
      resultJson([
        { name: "count", value: "3", isText: false, isCut: false },
        { name: "tags", value: '["a"]', isText: false, isCut: false },
        {
          name: "url",
          value: "https://northwind.example",
          isText: true,
          isCut: false,
        },
        { name: "next", value: null, isText: false, isCut: false },
      ]),
    ),
  ).toEqual({
    count: 3,
    tags: ["a"],
    url: "https://northwind.example",
    next: null,
  });
});

it("names who asked for a call, and says only what it was when an old call kept no name", () => {
  expect(callerName({ kind: "person" })).toBe("You");
  expect(callerName({ ...AGENT, agent: "Claude" })).toBe("Claude");
  expect(callerName({ ...FLOW, flow: "client-report" })).toBe("/client-report");
  expect(callerName({ ...AGENT, agent: "" })).toBe("An agent");
  expect(callerName({ ...FLOW, flow: "" })).toBe("A flow");
});
