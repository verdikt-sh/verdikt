import type { OrganisationServerUpdate } from "@repo/sdk";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { ServerVersionLine } from "~/features/settings/components/server-version-line";

const UPDATE: OrganisationServerUpdate = {
  orgId: "northwind",
  organisation: "Northwind",
  version: "0.8.0",
  way: "none",
  offered: {
    version: "0.9.0",
    url: "https://example.com/0.9.0",
    breaking: { changes: [], isComplete: true },
    outdatedDevices: null,
  },
  progress: null,
};

function renderLine(update: OrganisationServerUpdate) {
  const onAsk = vi.fn();
  const onDismiss = vi.fn();
  render(
    <ServerVersionLine update={update} onAsk={onAsk} onDismiss={onDismiss} />,
  );
  return { onAsk, onDismiss };
}

it("names the version and offers the newer one", () => {
  const { onAsk } = renderLine(UPDATE);
  expect(screen.getByText("0.8.0 · 0.9.0 is out")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Update server" }));

  expect(onAsk).toHaveBeenCalledOnce();
});

it("only names the version when nothing newer is out", () => {
  renderLine({ ...UPDATE, offered: null });

  expect(screen.getByText("0.8.0")).toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("cannot start a second update while one runs", () => {
  renderLine({
    ...UPDATE,
    progress: {
      from: "0.8.0",
      to: "0.9.0",
      phase: "updating",
      failure: null,
    },
  });

  expect(screen.getByRole("button", { name: "Updating…" })).toBeDisabled();
});

it("says why it failed, and is dismissed", () => {
  const { onDismiss } = renderLine({
    ...UPDATE,
    progress: {
      from: "0.8.0",
      to: "0.9.0",
      phase: "failed",
      failure: "image-missing",
    },
  });
  expect(screen.getByText(/could not be downloaded/u)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

  expect(onDismiss).toHaveBeenCalledOnce();
});
