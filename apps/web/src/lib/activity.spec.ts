import { ACTIVITY_PREFIX } from "@repo/sdk/electron-bridge";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  trackAction,
  trackActivity,
  trackCommand,
  trackScreen,
} from "~/lib/activity";

const UUID = "0193f5a0-7c1e-7a00-8000-000000000001";

const info = vi.spyOn(console, "info").mockReturnValue();

beforeEach(() => {
  info.mockClear();
});

function tracked(): unknown[] {
  return info.mock.calls.map(([line]): unknown =>
    JSON.parse(String(line).slice(ACTIVITY_PREFIX.length)),
  );
}

it("prints an activity the main process recognises", () => {
  trackActivity({ kind: "shortcut", name: "new-task" });

  expect(info).toHaveBeenCalledExactlyOnceWith(
    `${ACTIVITY_PREFIX}{"kind":"shortcut","name":"new-task"}`,
  );
});

it("names a screen by its route pattern, and stays quiet without one", () => {
  trackScreen("/tasks/$taskId");
  trackScreen(undefined);

  expect(tracked()).toEqual([{ kind: "screen", name: "/tasks/$taskId" }]);
});

describe("an action", () => {
  it("is named by its procedure, never by what it was given", () => {
    trackAction([["task", "create"], { type: "mutation", input: "secret" }]);

    expect(tracked()).toEqual([{ kind: "action", name: "task.create" }]);
  });

  it("is not tracked without a procedure", () => {
    trackAction(undefined);
    trackAction(["hand-made"]);

    expect(tracked()).toEqual([]);
  });
});

it.each([
  ["page:settings/repos", "page:settings/repos"],
  ["create:task", "create:task"],
  ["link", "link"],
  [`task:${UUID}`, "task"],
  [`recent:session:${UUID}`, "recent"],
  [`switch:${UUID}`, "switch"],
])("names the command %s as %s", (id, name) => {
  trackCommand(id);

  expect(tracked()).toEqual([{ kind: "command", name }]);
});
