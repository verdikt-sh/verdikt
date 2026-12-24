import type { ListedLocalFile } from "@repo/sdk";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import {
  DiscardFilesButton,
  notifyKept,
} from "~/features/flows/components/discard-files-dialog";

const notify = vi.hoisted(() => vi.fn<(code: string) => void>());

vi.mock("~/lib/notify", () => ({ notify }));

const SKILL: ListedLocalFile = {
  path: ".claude/skills/plan/SKILL.md",
  change: "changed",
  digest: "d1",
};
const NOTES: ListedLocalFile = {
  path: ".claude/skills/plan/notes.md",
  change: "new",
  digest: "d1",
};
const LATER: ListedLocalFile = {
  path: "scripts/later.sh",
  change: "new",
  digest: "d1",
};

it("lists the exact files, and discards those alone though the list grew since the dialog opened", async () => {
  const onDiscard = vi.fn<(files: ListedLocalFile[]) => void>();
  const button = (files: ListedLocalFile[]) => (
    <DiscardFilesButton
      label="Discard changes"
      title="Discard?"
      description={(listed) => `${String(listed.length)} files go back.`}
      files={files}
      pending={false}
      onDiscard={onDiscard}
    />
  );
  const { rerender } = render(button([SKILL, NOTES]));
  await userEvent.click(
    screen.getByRole("button", { name: "Discard changes" }),
  );

  rerender(button([SKILL, NOTES, LATER]));

  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("2 files go back.");
  expect(
    within(dialog)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual([`${SKILL.path}put back`, `${NOTES.path}deleted`]);
  await userEvent.click(
    within(dialog).getByRole("button", { name: /^Discard/u }),
  );
  expect(onDiscard).toHaveBeenCalledWith([SKILL, NOTES]);
});

it("says so when a file listed was left as it is, and nothing otherwise", () => {
  notifyKept({ restored: 1, deleted: 0, kept: 0 });
  expect(notify).not.toHaveBeenCalled();

  notifyKept({ restored: 0, deleted: 0, kept: 1 });
  expect(notify).toHaveBeenCalledWith("FLOW.FILES_CHANGED_SINCE");
});
