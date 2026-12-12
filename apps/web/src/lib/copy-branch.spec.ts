import { beforeEach, expect, it, vi } from "vitest";

import { copyBranch } from "~/lib/copy-branch";

const host = vi.hoisted(() => ({
  notify: vi.fn<(code: string) => void>(),
  writeText: vi.fn<(text: string) => Promise<void>>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

beforeEach(() => {
  host.notify.mockReset();
  host.writeText.mockReset();
  host.writeText.mockResolvedValue();
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: host.writeText },
    configurable: true,
  });
});

it("copies the branch name and says so", async () => {
  await copyBranch("verdikt/fix-login");

  expect(host.writeText).toHaveBeenCalledExactlyOnceWith("verdikt/fix-login");
  expect(host.notify).toHaveBeenCalledExactlyOnceWith("TASK.BRANCH_COPIED");
});

it("says the branch name could not be copied when the clipboard refuses it", async () => {
  host.writeText.mockRejectedValue(new Error("denied"));

  await copyBranch("verdikt/fix-login");

  expect(host.notify).toHaveBeenCalledExactlyOnceWith("TASK.BRANCH_NOT_COPIED");
});
