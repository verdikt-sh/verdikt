import { afterEach, describe, expect, it } from "vitest";

import { keepsFocusOutside } from "~/features/terminal/lib/focus-within";

afterEach(() => {
  document.body.replaceChildren();
});

function placeOutside(field: HTMLElement, into?: HTMLElement): HTMLElement {
  const container = document.createElement("div");
  document.body.append(container, into ?? field);
  if (into !== undefined) into.append(field);
  return container;
}

describe("keepsFocusOutside", () => {
  it.each([
    ["an input", () => document.createElement("input")],
    ["a textarea", () => document.createElement("textarea")],
  ])("tells the user types in %s outside the container", (_case, make) => {
    const field = make();
    const container = placeOutside(field);

    field.focus();

    expect(keepsFocusOutside(container)).toBe(true);
  });

  it("tells nothing is typed outside when the focus is inside the container, on a button or nowhere", () => {
    const container = document.createElement("div");
    const inside = document.createElement("textarea");
    const button = document.createElement("button");
    container.append(inside);
    document.body.append(container, button);

    expect(keepsFocusOutside(container)).toBe(false);
    inside.focus();
    expect(keepsFocusOutside(container)).toBe(false);
    button.focus();
    expect(keepsFocusOutside(container)).toBe(false);
  });

  it("tells the user is in a menu opened outside the container", () => {
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    const entry = document.createElement("div");
    entry.setAttribute("role", "menuitem");
    entry.tabIndex = -1;
    menu.append(entry);
    const container = document.createElement("div");
    document.body.append(container, menu);

    entry.focus();

    expect(keepsFocusOutside(container)).toBe(true);
  });

  it("does not count the field of another terminal", () => {
    const other = document.createElement("div");
    other.className = "xterm";
    const field = document.createElement("textarea");
    const container = placeOutside(field, other);

    field.focus();

    expect(keepsFocusOutside(container)).toBe(false);
  });
});
