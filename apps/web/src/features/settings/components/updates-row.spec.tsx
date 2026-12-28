import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import {
  RELEASES_URL,
  UpdatesRow,
} from "~/features/settings/components/updates-row";
import type { UpdateState } from "~/features/settings/hooks/use-update-state";

const RELEASE = {
  version: "0.5.0",
  url: "https://github.com/verdikt-sh/verdikt/releases/tag/v0.5.0",
  breaking: { changes: [], isComplete: true },
};

type Actions = {
  onCheckNow?: () => void;
  onInstall?: () => void;
  onMove?: () => void;
};

function renderRow(
  update: UpdateState,
  { onCheckNow = vi.fn(), onInstall = vi.fn(), onMove = vi.fn() }: Actions = {},
) {
  render(
    <UpdatesRow
      update={update}
      onCheckNow={onCheckNow}
      onInstall={onInstall}
      onMove={onMove}
    />,
  );
}

it("checks for updates now from the Updates row", () => {
  const onCheckNow = vi.fn();
  renderRow({ status: "idle" }, { onCheckNow });

  fireEvent.click(screen.getByRole("button", { name: "Check now" }));

  expect(onCheckNow).toHaveBeenCalledOnce();
});

it.each([
  [{ status: "checking" }, "Looking for a newer release…"],
  [{ status: "current" }, "Verdikt is up to date."],
  [
    { status: "unread" },
    "The releases on GitHub could not be read. Check again later.",
  ],
  [
    { status: "failed" },
    "The releases on GitHub could not be read. Check again later.",
  ],
  [{ status: "unchecked" }, "This build does not look for updates."],
  [{ status: "newer", ...RELEASE }, "Verdikt 0.5.0 is out"],
  [{ status: "downloading", ...RELEASE }, "Downloading Verdikt 0.5.0…"],
] as const)("says where updates stand for %o", (update, text) => {
  renderRow(update);

  expect(screen.getByText(text)).toBeInTheDocument();
});

it("keeps Check now unavailable while it checks", () => {
  renderRow({ status: "checking" });

  expect(screen.getByRole("button", { name: "Check now" })).toBeDisabled();
});

it("restarts to update once the newer release is ready", () => {
  const onInstall = vi.fn();
  renderRow({ status: "ready", ...RELEASE }, { onInstall });

  expect(screen.getByText("Verdikt 0.5.0 is ready")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Restart to update" }));
  expect(onInstall).toHaveBeenCalledOnce();
});

it("shows the breaking changes before it restarts", () => {
  const onInstall = vi.fn();
  renderRow(
    {
      status: "ready",
      ...RELEASE,
      breaking: {
        changes: [{ version: "0.5.0", text: "flows move" }],
        isComplete: true,
      },
    },
    { onInstall },
  );

  fireEvent.click(screen.getByRole("button", { name: "Restart to update" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText("flows move")).toBeInTheDocument();
  expect(onInstall).not.toHaveBeenCalled();

  fireEvent.click(dialog.getByRole("button", { name: /^Restart to update/u }));
  expect(onInstall).toHaveBeenCalledOnce();
});

it("offers the move to Applications when updates in place are blocked", () => {
  const onMove = vi.fn();
  renderRow({ status: "outside-applications", ...RELEASE }, { onMove });

  expect(screen.getByText("Verdikt 0.5.0 is out")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Move to Applications" }));
  expect(onMove).toHaveBeenCalledOnce();
});

it.each([
  [{ status: "newer", ...RELEASE } as const, RELEASE.url],
  [{ status: "current" } as const, RELEASES_URL],
])("opens the release notes for %o", (update, url) => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  renderRow(update);

  fireEvent.click(screen.getByRole("button", { name: "Release notes" }));

  expect(open).toHaveBeenCalledWith(url, "_blank", "noopener");
  open.mockRestore();
});
