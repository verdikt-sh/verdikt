import type { ScopeSettings } from "@repo/sdk";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { scopeSettings, storageChoices } from "~/__tests__/device-storage";
import { NORTHWIND_ID } from "~/__tests__/server-state";
import { MoveDialog } from "~/features/settings/components/storage/move-dialog";
import { storageViewOf } from "~/features/settings/lib/storage-view";

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({});
});

const KEEPS: ScopeSettings["serverKeeps"] = [
  {
    kind: "conversations",
    isKept: true,
    days: null,
    daysAfterArchive: null,
    maxBytes: null,
    hasTotalLimit: false,
    whenFull: "stop",
    startsAt: null,
  },
];

function open(over: Partial<ScopeSettings>, hidesSecrets = false): void {
  const view = storageViewOf({
    choices: storageChoices([scopeSettings(NORTHWIND_ID, over)]),
    asked: NORTHWIND_ID,
    nameOf: () => "Northwind",
  });
  if (view === null) {
    throw new Error("no scope to show");
  }
  render(
    <MoveDialog
      name="conversations"
      view={view}
      preview={{
        bytes: 1000,
        count: 1,
        waits: true,
        leavesAt: null,
        items: [],
        stays: [],
        hidesSecrets,
      }}
      opener={null}
      onClose={vi.fn()}
      onConfirm={vi.fn()}
    />,
  );
}

const move = () => screen.getByRole("button", { name: /^Move/ });

it.each<[string, Partial<ScopeSettings>, string]>([
  [
    "knows it",
    { serverKeeps: KEEPS },
    "Northwind keeps conversations with no time limit.",
  ],
  [
    "cannot read it",
    { isServerKeepsUnread: true },
    "What Northwind keeps cannot be read now. Nothing leaves before it can.",
  ],
])(
  "can be confirmed once it says what the server keeps (it %s)",
  (_case, over, text) => {
    open(over);

    expect(screen.getByText(text)).toBeInTheDocument();
    expect(move()).toBeEnabled();
  },
);

it("waits for what the server keeps before it can be confirmed", () => {
  open({});

  expect(screen.getByText("Reading what Northwind keeps…")).toBeInTheDocument();
  expect(move()).toBeDisabled();
});

it.each([true, false])(
  "speaks of secrets only when what moves may hold one (%s)",
  (hidesSecrets) => {
    open({ serverKeeps: KEEPS }, hidesSecrets);

    expect(
      screen.queryAllByText("Secrets stay hidden in what comes back"),
    ).toHaveLength(hidesSecrets ? 1 : 0);
  },
);
