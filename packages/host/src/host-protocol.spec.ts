import {
  HOST_CLEAR_NOTIFICATIONS,
  HOST_CONNECT,
  HOST_FOLDER_PICKED,
  HOST_PICK_FOLDER,
  HOST_READY,
  HOST_THEME,
  HOST_WAKE,
  isHostToParentMessage,
  isParentToHostMessage,
} from "@repo/host/host-protocol";
import { describe, expect, it } from "vitest";

describe("the host protocol", () => {
  it("takes a picked folder or a cancelled pick from the parent, with its request", () => {
    expect(
      isParentToHostMessage({
        type: HOST_FOLDER_PICKED,
        requestId: "r1",
        path: "/code/platform",
      }),
    ).toBe(true);
    expect(
      isParentToHostMessage({
        type: HOST_FOLDER_PICKED,
        requestId: "r1",
        path: null,
      }),
    ).toBe(true);
  });

  it.each([
    ["no request", { type: HOST_FOLDER_PICKED, path: "/code" }],
    [
      "an empty request",
      { type: HOST_FOLDER_PICKED, requestId: "", path: null },
    ],
    ["no path", { type: HOST_FOLDER_PICKED, requestId: "r1" }],
    ["an empty path", { type: HOST_FOLDER_PICKED, requestId: "r1", path: "" }],
    [
      "a path that is not text",
      { type: HOST_FOLDER_PICKED, requestId: "r1", path: 3 },
    ],
  ])("refuses a picked folder with %s", (_name, message) => {
    expect(isParentToHostMessage(message)).toBe(false);
  });

  it("takes a wake from the parent", () => {
    expect(isParentToHostMessage({ type: HOST_WAKE })).toBe(true);
  });

  it("still takes the messages it took before", () => {
    expect(isParentToHostMessage({ type: HOST_CONNECT })).toBe(true);
    expect(isParentToHostMessage({ type: HOST_PICK_FOLDER })).toBe(false);
  });

  it("sends the parent a pick with its request, and nothing without one", () => {
    expect(
      isHostToParentMessage({ type: HOST_PICK_FOLDER, requestId: "r1" }),
    ).toBe(true);
    expect(isHostToParentMessage({ type: HOST_PICK_FOLDER })).toBe(false);
    expect(
      isHostToParentMessage({ type: HOST_PICK_FOLDER, requestId: 1 }),
    ).toBe(false);
    expect(isHostToParentMessage({ type: HOST_THEME, theme: "dark" })).toBe(
      true,
    );
    expect(isHostToParentMessage({ type: HOST_READY, bootMs: 1, pid: 1 })).toBe(
      true,
    );
  });

  it("asks the parent to clear the notifications of a session or a flow run, and of none it cannot name", () => {
    expect(
      isHostToParentMessage({
        type: HOST_CLEAR_NOTIFICATIONS,
        scope: { kind: "run", runId: "run-1" },
      }),
    ).toBe(true);
    for (const scope of [
      undefined,
      { kind: "run" },
      { kind: "session", sessionId: "" },
    ]) {
      expect(
        isHostToParentMessage({
          type: HOST_CLEAR_NOTIFICATIONS,
          scope,
        }),
      ).toBe(false);
    }
  });
});
