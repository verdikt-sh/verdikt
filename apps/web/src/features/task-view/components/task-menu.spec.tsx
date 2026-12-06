import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { TaskMenu } from "~/features/task-view/components/task-menu";
import type { MoveTarget } from "~/hooks/use-move-to-organisation";

const NORTHWIND = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000001",
  name: "Northwind",
};
const CONTOSO = {
  orgId: "0193f5a0-7c1e-7a00-8000-000000000002",
  name: "Contoso",
};

function openMenu(
  canArchive: boolean,
  moveTargets: readonly MoveTarget[] = [],
) {
  const handlers = {
    onRename: vi.fn<() => void>(),
    onCopyBranch: vi.fn<(branch: string) => void>(),
    onArchive: vi.fn<() => void>(),
    onMoveToOrganisation: vi.fn<(target: MoveTarget) => void>(),
  };
  render(
    <TooltipProvider>
      <TaskMenu
        branch="fix-login"
        canArchive={canArchive}
        moveTargets={moveTargets}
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
  const { menu } = openMenu(true);

  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent),
  ).toEqual(["Rename", "Copy branch name", "Archive"]);
  expect(within(menu).getByRole("separator")).toBeInTheDocument();
});

it("hands Archive to its caller", () => {
  const { menu, onArchive } = openMenu(true);

  fireEvent.click(within(menu).getByRole("menuitem", { name: "Archive" }));

  expect(onArchive).toHaveBeenCalledOnce();
});

it("offers no Archive, and no separator, while the task cannot be archived", () => {
  const { menu } = openMenu(false);

  expect(
    within(menu).queryByRole("menuitem", { name: "Archive" }),
  ).not.toBeInTheDocument();
  expect(within(menu).queryByRole("separator")).not.toBeInTheDocument();
});

it("offers Move to the one organisation connected, before Archive", () => {
  const { menu, onMoveToOrganisation } = openMenu(true, [NORTHWIND]);

  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent),
  ).toEqual(["Rename", "Copy branch name", "Move to Northwind", "Archive"]);

  fireEvent.click(
    within(menu).getByRole("menuitem", { name: "Move to Northwind" }),
  );

  expect(onMoveToOrganisation).toHaveBeenCalledWith(NORTHWIND);
});

it("offers each organisation in a submenu when there are several", async () => {
  const { menu, onMoveToOrganisation } = openMenu(true, [NORTHWIND, CONTOSO]);

  const submenu = within(menu).getByRole("menuitem", {
    name: "Move to organization",
  });
  fireEvent.keyDown(submenu, { key: "ArrowRight" });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Contoso" }));

  expect(onMoveToOrganisation).toHaveBeenCalledWith(CONTOSO);
});
