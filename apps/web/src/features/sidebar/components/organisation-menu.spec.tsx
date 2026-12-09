import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import {
  OrganisationMenu,
  type OrganisationMenuProps,
} from "~/features/sidebar/components/organisation-menu";

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";
const CONTOSO = "0193f5a0-7c1e-7a00-8000-000000000002";

const ORGANISATIONS = [
  { orgId: NORTHWIND, name: "Northwind", unread: false, leaving: false },
  { orgId: CONTOSO, name: "Contoso", unread: true, leaving: false },
];

function pageSaying(text: string) {
  return () => <p>{text}</p>;
}

async function renderMenu(props: Partial<OrganisationMenuProps> = {}) {
  const onSwitch = vi.fn<(space: string | null) => void>();
  const rootRoute = createRootRoute();
  const home = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => (
      <OrganisationMenu
        organisations={ORGANISATIONS}
        current={NORTHWIND}
        personalUnread={false}
        onSwitch={onSwitch}
        {...props}
      >
        Northwind
      </OrganisationMenu>
    ),
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      home,
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/settings/organization",
        component: pageSaying("Organization settings"),
      }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/settings/organization/connect",
        component: pageSaying("Connect form"),
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
  const trigger = await screen.findByRole("button", { name: /Northwind/ });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  await screen.findByRole("menu");
  return { onSwitch };
}

it("lists Personal first, then each organisation, with the shown space checked", async () => {
  await renderMenu();

  const spaces = screen.getAllByRole("menuitemradio");
  expect(spaces).toHaveLength(3);
  expect(spaces[0]).toHaveAccessibleName("Personal");
  expect(spaces[1]).toHaveAccessibleName("Northwind");
  expect(spaces[2]).toHaveAccessibleName(/^Contoso/);
  expect(spaces[1]).toBeChecked();
  expect(spaces[0]).not.toBeChecked();
});

it("checks Personal when it is the shown space", async () => {
  await renderMenu({ current: null });

  expect(screen.getByRole("menuitemradio", { name: "Personal" })).toBeChecked();
});

it("marks an organisation with unread activity by an accessible dot", async () => {
  await renderMenu();

  const dots = screen.getAllByLabelText("Unread activity");
  expect(dots).toHaveLength(1);
  expect(
    screen.getByRole("menuitemradio", { name: /Contoso/ }),
  ).toContainElement(dots[0] ?? null);
});

it("marks Personal with unread activity by the same dot", async () => {
  await renderMenu({
    organisations: ORGANISATIONS.map((organisation) => ({
      ...organisation,
      unread: false,
    })),
    personalUnread: true,
  });

  expect(
    screen.getByRole("menuitemradio", { name: /^Personal/ }),
  ).toContainElement(screen.getByLabelText("Unread activity"));
});

it.each([
  ["an organisation", { personalUnread: false }],
  ["Personal", { personalUnread: true, organisations: [] }],
])("marks the trigger when %s has unread activity", async (_, props) => {
  await renderMenu(props);

  expect(screen.getByRole("button", { name: /Northwind/ })).toContainElement(
    screen.getByLabelText("Unread activity in another space"),
  );
});

it("leaves the trigger unmarked when no other space has unread activity, nor one being left", async () => {
  await renderMenu({
    organisations: [
      { orgId: NORTHWIND, name: "Northwind", unread: false, leaving: false },
      { orgId: CONTOSO, name: "Contoso", unread: true, leaving: true },
    ],
  });

  expect(
    screen.queryByLabelText("Unread activity in another space"),
  ).not.toBeInTheDocument();
});

it("shows an organisation being left as Leaving…, and lets nobody switch to it", async () => {
  const { onSwitch } = await renderMenu({
    organisations: [
      { orgId: NORTHWIND, name: "Northwind", unread: false, leaving: false },
      { orgId: CONTOSO, name: "Contoso", unread: false, leaving: true },
    ],
  });

  const contoso = screen.getByRole("menuitemradio", { name: /Contoso/ });
  fireEvent.click(contoso);

  expect(contoso).toHaveAccessibleName(/^Contoso\s*Leaving…$/u);
  expect(contoso).toHaveAttribute("aria-disabled", "true");
  expect(onSwitch).not.toHaveBeenCalled();
});

it.each([
  ["Contoso", CONTOSO],
  ["Personal", null],
])("switches to %s", async (name, space) => {
  const { onSwitch } = await renderMenu();

  fireEvent.click(
    screen.getByRole("menuitemradio", { name: new RegExp(name) }),
  );

  expect(onSwitch).toHaveBeenCalledWith(space);
});

it.each([
  ["Join another organization", "Connect form"],
  ["Organization settings", "Organization settings"],
])("leads from %s to its page", async (item, page) => {
  await renderMenu();

  fireEvent.click(screen.getByRole("menuitem", { name: item }));

  expect(await screen.findByText(page)).toBeInTheDocument();
});
