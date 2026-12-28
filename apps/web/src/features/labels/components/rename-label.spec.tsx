import type { LabelNow, RenamedLabel, UsedLabel } from "@repo/sdk";
import type { Label } from "@repo/sdk/label";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import { RenameLabel } from "~/features/labels/components/rename-label";
import { usedLabelsQuery } from "~/lib/label-queries";

const host = vi.hoisted(() => ({
  rename: vi.fn<(input: unknown) => Promise<RenamedLabel>>(),
  undoNames: vi.fn<(input: unknown) => Promise<never>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    label: { rename: host.rename, undoNames: host.undoNames },
  });
});

const ACME: Label = { key: "client", value: "acme" };
const NOVA: Label = { key: "client", value: "nova" };
const URGENT: Label = { key: "urgent", value: null };

const USED: UsedLabel[] = [
  { label: ACME, tasks: 14 },
  { label: NOVA, tasks: 3 },
  { label: URGENT, tasks: 1 },
];

const RENAMED: LabelNow[] = [
  { label: { key: "client", value: "globex" }, now: NOVA },
  { label: { key: "client", value: "old" }, now: { ...NOVA, value: "Orbit" } },
  { label: { key: "asap", value: null }, now: { key: "client", value: null } },
];

const onClose = vi.fn<() => void>();

beforeEach(() => {
  host.rename.mockReset();
  host.undoNames.mockReset();
  onClose.mockReset();
});

function Renaming({ label }: { label: Label }) {
  const [shown, setShown] = useState(true);
  return shown ? (
    <RenameLabel
      ask={{ kind: "rename", taskId: null, orgId: null, label }}
      opener={null}
      onClose={() => {
        onClose();
        setShown(false);
      }}
    />
  ) : null;
}

function open(label: Label, used: UsedLabel[] = USED): void {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(usedLabelsQuery(null).queryKey, {
    labels: used,
    renamed: RENAMED,
  });
  render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <ToasterMount />
        <Renaming label={label} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

function type(text: string): void {
  fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });
}

it.each([
  [1, "Changes 1 task and its costs."],
  [2, "Changes 2 tasks, archived ones included, and their costs."],
])("says plainly what a rename changes on %i of them", (tasks, said) => {
  open(ACME, [{ label: ACME, tasks }]);

  expect(screen.getByText(said)).toBeInTheDocument();
});

it("says how many tasks a value it merges with has", () => {
  open(ACME);
  type("nova");

  expect(
    screen.getByText("Merges with client=nova. 3 tasks."),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Merge" })).toBeEnabled();
});

it("announces the merge an old name leads to, then names the label it merged with", async () => {
  host.rename.mockResolvedValue({
    tasks: 14,
    to: NOVA,
    merged: true,
    undo: [],
  });
  open(ACME);
  type("Globex");

  expect(
    screen.getByText("Merges with client=nova. 3 tasks."),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Merge" }));

  expect(
    await screen.findByText("client=acme merged with client=nova"),
  ).toBeInTheDocument();
});

it("says what an old name nobody uses becomes", () => {
  open(ACME);
  type("old");
  expect(
    screen.getByText("Becomes client=Orbit. Flow files are not changed."),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Rename" })).toBeEnabled();
});

it("lets a label take back a name it had", () => {
  open(NOVA);
  type("globex");

  expect(screen.getByText("Flow files are not changed.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Rename" })).toBeEnabled();
});

it("refuses an old word that leads to a key that has values", () => {
  open(URGENT);
  type("asap");

  expect(screen.getByRole("textbox")).toBeInvalid();
  expect(screen.getByRole("button", { name: "Rename" })).toBeDisabled();
});

it("refuses to turn a word into a key that has values", () => {
  open(URGENT);
  type("client");

  expect(screen.getByRole("textbox")).toBeInvalid();
  expect(screen.getByRole("button", { name: "Rename" })).toBeDisabled();
});

it("sends one rename for a double click, then offers to undo it", async () => {
  const change = {
    before: {
      key: "client",
      value: "acme",
      toKey: null,
      toValue: null,
      hiddenBefore: null,
      namedAt: "2026-12-01T00:00:00.000Z",
      deleted: true,
    },
    changedAt: "2026-12-01T00:00:00.000Z",
  };
  host.rename.mockResolvedValue({
    tasks: 14,
    to: { ...ACME, value: "acme corp" },
    merged: false,
    undo: [change],
  });
  host.undoNames.mockReturnValue(new Promise(() => undefined));
  open(ACME);
  type("acme corp");

  fireEvent.click(screen.getByRole("button", { name: "Rename" }));
  fireEvent.click(screen.getByRole("button", { name: "Rename" }));
  fireEvent.click(await screen.findByRole("button", { name: "Undo" }));

  await vi.waitFor(() => {
    expect(host.undoNames).toHaveBeenCalledWith({
      orgId: null,
      undo: [change],
    });
  });
  expect(host.rename).toHaveBeenCalledOnce();
  expect(onClose).toHaveBeenCalledOnce();
});

it("keeps the dialog and what is typed when the rename is refused", async () => {
  host.rename.mockRejectedValue(new Error("refused"));
  open(ACME);
  type("acme corp");
  fireEvent.click(screen.getByRole("button", { name: "Rename" }));

  expect(
    await screen.findByText("The label could not be renamed"),
  ).toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox")).toHaveValue("acme corp");
});
