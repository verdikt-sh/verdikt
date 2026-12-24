import type { ListedLocalFile } from "@repo/sdk";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { DiscardFilesButton } from "~/features/flows/components/discard-files-dialog";

const SKILL: ListedLocalFile = {
  path: ".claude/skills/plan/SKILL.md",
  change: "changed",
};
const NOTES: ListedLocalFile = {
  path: ".claude/skills/plan/notes.md",
  change: "new",
};
const LATER: ListedLocalFile = { path: "scripts/later.sh", change: "new" };

it("lists the exact files, and discards those alone though the list grew since the dialog opened", async () => {
  const onDiscard = vi.fn<(files: ListedLocalFile[]) => void>();
  const button = (files: ListedLocalFile[]) => (
    <DiscardFilesButton
      label="Discard changes"
      title="Discard?"
      description="These files go back."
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
