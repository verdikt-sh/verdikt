import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { TaskMenu } from "~/features/task-view/components/task-menu";
import type { MoveTarget } from "~/hooks/use-move-request";
import type { FlowEntry, FlowEntryId } from "~/lib/flow-entries";

const NORTHWIND = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  name: "Northwind",
};
const CONTOSO = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000002",
  name: "Contoso",
};

const FLOW_ENTRIES: readonly FlowEntry[] = [
  {
    id: "next-step",
    label: "Next step: /open-pr",
    shortcut: "next-flow-step",
    link: null,
  },
  {
    id: "open-graph",
    label: "Open flow graph",
    shortcut: "toggle-flow-graph",
    link: null,
  },
];

function openMenu({
  canArchive,
  moveTargets = [],
  flowEntries = [],
}: {
  canArchive: boolean;
  moveTargets?: readonly MoveTarget[];
  flowEntries?: readonly FlowEntry[];
}) {
  const handlers = {
    onFlowEntry: vi.fn<(id: FlowEntryId) => void>(),
    onRename: vi.fn<() => void>(),
    onAddLabel: vi.fn<(opener: HTMLElement | null) => void>(),
    onCopyBranch: vi.fn<(branch: string) => void>(),
    onArchive: vi.fn<() => void>(),
    onMove: vi.fn<(target: MoveTarget, opener: HTMLElement | null) => void>(),
  };
  render(
    <TooltipProvider>
      <TaskMenu
        branch="fix-login"
        canArchive={canArchive}
        moveTargets={moveTargets}
        flowEntries={flowEntries}
        {...handlers}
      />
    </TooltipProvider>,
  );
  fireEvent.pointerDown(screen.getByRole("button", { name: "More actions" }), {
    button: 0,
    ctrlKey: false,
  });
  return { ...handlers, menu: screen.getByRole("menu") };
}

it("ends with Archive, after a separator, as the mockup does", () => {
  const { menu } = openMenu({ canArchive: true });

  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent),
  ).toEqual(["Rename", "Add a label", "Copy branch name", "Archive"]);
  expect(within(menu).getByRole("separator")).toBeInTheDocument();
});

it("hands Add a label to its caller, with the button to come back to", () => {
  const { menu, onAddLabel } = openMenu({ canArchive: true });

  fireEvent.click(within(menu).getByRole("menuitem", { name: "Add a label" }));

  expect(onAddLabel).toHaveBeenCalledWith(
    screen.getByLabelText("More actions"),
  );
});

it("hands Archive to its caller", () => {
  const { menu, onArchive } = openMenu({ canArchive: true });

  fireEvent.click(within(menu).getByRole("menuitem", { name: "Archive" }));

  expect(onArchive).toHaveBeenCalledOnce();
});

it("offers no Archive, and no separator, while the task cannot be archived", () => {
  const { menu } = openMenu({ canArchive: false });

  expect(
    within(menu).queryByRole("menuitem", { name: "Archive" }),
  ).not.toBeInTheDocument();
  expect(within(menu).queryByRole("separator")).not.toBeInTheDocument();
});

it("offers Move to the one organisation connected, before Archive", () => {
  const { menu, onMove } = openMenu({
    canArchive: true,
    moveTargets: [NORTHWIND],
  });

  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent),
  ).toEqual([
    "Rename",
    "Add a label",
    "Copy branch name",
    "Move to Northwind",
    "Archive",
  ]);

  fireEvent.click(
    within(menu).getByRole("menuitem", { name: "Move to Northwind" }),
  );

  expect(onMove).toHaveBeenCalledWith(
    NORTHWIND,
    screen.getByLabelText("More actions"),
  );
});

it("offers Move to Personal for a task of an organisation, before Archive", () => {
  const personal = { orgId: null, name: "Personal", from: NORTHWIND } as const;
  const { menu, onMove } = openMenu({
    canArchive: true,
    moveTargets: [personal],
  });

  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent),
  ).toEqual([
    "Rename",
    "Add a label",
    "Copy branch name",
    "Move to Personal",
    "Archive",
  ]);

  fireEvent.click(
    within(menu).getByRole("menuitem", { name: "Move to Personal" }),
  );

  expect(onMove).toHaveBeenCalledWith(
    personal,
    screen.getByLabelText("More actions"),
  );
});

it("offers each organisation in a submenu when there are several", async () => {
  const { menu, onMove } = openMenu({
    canArchive: true,
    moveTargets: [NORTHWIND, CONTOSO],
  });

  const submenu = within(menu).getByRole("menuitem", {
    name: "Move to organization",
  });
  fireEvent.keyDown(submenu, { key: "ArrowRight" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Contoso" }));

  expect(onMove).toHaveBeenCalledWith(
    CONTOSO,
    screen.getByLabelText("More actions"),
  );
});

it("puts the flow's entries after a separator, before Archive, without icons", () => {
  const { menu, onFlowEntry } = openMenu({
    canArchive: true,
    flowEntries: FLOW_ENTRIES,
  });

  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent),
  ).toEqual([
    "Rename",
    "Add a label",
    "Copy branch name",
    "Next step: /open-pr",
    "Open flow graph",
    "Archive",
  ]);
  expect(within(menu).getAllByRole("separator")).toHaveLength(2);

  fireEvent.click(
    within(menu).getByRole("menuitem", { name: "Open flow graph" }),
  );

  expect(onFlowEntry).toHaveBeenCalledExactlyOnceWith("open-graph");
});
