import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";

afterEach(() => {
  vi.restoreAllMocks();
});

function keepClosingMenusMounted(): void {
  const computed = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
    const style = computed(element);
    if (element.getAttribute("role") !== "menu") {
      return style;
    }
    return new Proxy(style, {
      get: (target, key) =>
        key === "animationName"
          ? `menu-${element.getAttribute("data-state") ?? "none"}`
          : (Reflect.get(target, key) as unknown),
    });
  });
}

it("opens again when its trigger is clicked while the menu is still leaving", async () => {
  keepClosingMenusMounted();
  const user = userEvent.setup();
  render(
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger>Northwind</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>Contoso</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>,
  );

  await user.click(screen.getByRole("button", { name: "Northwind" }));
  await user.click(screen.getByRole("menuitem", { name: "Contoso" }));
  expect(screen.getByRole("menu", { hidden: true })).toHaveAttribute(
    "data-state",
    "closed",
  );
  await user.click(screen.getByRole("button", { name: "Northwind" }));

  expect(screen.getByRole("menu")).toHaveAttribute("data-state", "open");
});

it("closes when its trigger is clicked while the menu is open", async () => {
  const user = userEvent.setup();
  render(
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger>Northwind</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>Contoso</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>,
  );

  await user.click(screen.getByRole("button", { name: "Northwind" }));
  expect(screen.getByRole("menu")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Northwind" }));

  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
});
