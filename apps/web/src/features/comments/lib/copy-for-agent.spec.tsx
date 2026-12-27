import type { CommentThread } from "@repo/sdk";
import { beforeEach, expect, it, vi } from "vitest";

import { commentsForAgent } from "~/features/comments/lib/comments-for-agent";
import { copyForAgent } from "~/features/comments/lib/copy-for-agent";

const host = vi.hoisted(() => ({
  notify: vi.fn<(code: string) => void>(),
  writeText: vi.fn<(text: string) => Promise<void>>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

const THREAD: CommentThread = {
  id: "0190a4c0-0000-7000-8000-000000000071",
  taskId: "0190a4c0-0000-7000-8000-000000000001",
  path: "plan.md",
  anchor: { unit: "block", exact: "near", prefix: null, suffix: null },
  createdAt: "2026-11-20T10:00:00.000Z",
  resolvedAt: null,
  comments: [
    {
      writtenWith: null,
      id: "0190a4c0-0000-7000-8000-000000000081",
      author: { id: "0190a4c0-0000-7000-8000-0000000000a1", name: "Ada" },
      body: "On near",
      createdAt: "2026-11-20T10:00:00.000Z",
      editedAt: null,
      deleted: false,
    },
  ],
};

const COMMENTS = {
  path: "plan.md",
  threads: [THREAD],
  outdated: new Set([THREAD.id]),
};

beforeEach(() => {
  host.notify.mockReset();
  host.writeText.mockReset();
  host.writeText.mockResolvedValue();
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: host.writeText },
    configurable: true,
  });
});

it("copies the comments as the agent reads them, then says so", async () => {
  await copyForAgent(COMMENTS);

  expect(host.writeText).toHaveBeenCalledExactlyOnceWith(
    commentsForAgent(COMMENTS),
  );
  expect(host.notify).toHaveBeenCalledExactlyOnceWith("COMMENTS.COPIED");
});

it("says the comments could not be copied when the clipboard refuses them", async () => {
  host.writeText.mockRejectedValue(new Error("denied"));

  await copyForAgent(COMMENTS);

  expect(host.notify).toHaveBeenCalledExactlyOnceWith("COMMENTS.NOT_COPIED");
});
