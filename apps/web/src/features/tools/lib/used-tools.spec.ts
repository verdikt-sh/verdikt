import { expect, it } from "vitest";

import { toolCall } from "~/__tests__/tools";
import { callsText, usedToolsOf } from "~/features/tools/lib/used-tools";

it("gathers the calls of each tool by name, a personal tool apart from the project one", () => {
  const calls = [
    toolCall({ name: "videos/list" }),
    toolCall({ name: "stats/median" }),
    toolCall({ name: "videos/list" }),
    toolCall({ name: "stats/median", level: "personal" }),
  ];
  expect(
    usedToolsOf(calls).map((used) => [
      used.name,
      used.level,
      used.calls.length,
    ]),
  ).toEqual([
    ["stats/median", "project", 1],
    ["stats/median", "personal", 1],
    ["videos/list", "project", 2],
  ]);
});

it("counts the calls that ran, and says first that one waits or runs", () => {
  const passed = toolCall({ name: "a/b" });
  const refused = toolCall({ name: "a/b", status: "refused" });
  const running = toolCall({ name: "a/b", status: "running" });
  const waiting = toolCall({ name: "a/b", status: "waiting" });
  expect(callsText([passed, refused])).toBe("1 call");
  expect(callsText([passed, passed])).toBe("2 calls");
  expect(callsText([refused])).toBe("Not run");
  expect(callsText([passed, running])).toBe("Running");
  expect(callsText([running, waiting])).toBe("Waiting");
});
