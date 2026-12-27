import { expect, it } from "vitest";

import { toolCall } from "~/__tests__/tools";
import {
  callSeconds,
  callStateOf,
  resultJson,
} from "~/features/tools/lib/tool-call-text";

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
        { name: "count", value: "3", isCut: false },
        { name: "tags", value: '["a"]', isCut: false },
        { name: "url", value: "https://northwind.example", isCut: false },
        { name: "next", value: null, isCut: false },
      ]),
    ),
  ).toEqual({
    count: 3,
    tags: ["a"],
    url: "https://northwind.example",
    next: null,
  });
});
