import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useRenameField } from "~/hooks/use-rename-field";

afterEach(() => {
  document.body.replaceChildren();
});

function renameField(title = "Fix the login") {
  const onRename = vi.fn();
  const onClose = vi.fn();
  const input = document.createElement("input");
  input.value = title;
  document.body.append(input);
  const view = renderHook(
    ({ renaming }: { renaming: boolean }) =>
      useRenameField({ renaming, onRename, onClose }),
    { initialProps: { renaming: false } },
  );
  view.result.current.ref.current = input;
  view.rerender({ renaming: true });
  const blur = (): void => {
    view.result.current.onBlur({
      currentTarget: input,
    } as React.FocusEvent<HTMLInputElement>);
  };
  const press = (key: string): { defaultPrevented: boolean } => {
    const event = { key, currentTarget: input, defaultPrevented: false };
    view.result.current.onKeyDown({
      ...event,
      preventDefault: () => {
        event.defaultPrevented = true;
      },
    } as unknown as React.KeyboardEvent<HTMLInputElement>);
    return event;
  };
  return { input, view, onRename, onClose, blur, press };
}

it("puts the focus in the field once it opens, with the caret after the title and nothing selected", () => {
  const { input } = renameField();

  expect(input).toHaveFocus();
  expect(input.selectionStart).toBe("Fix the login".length);
  expect(input.selectionEnd).toBe("Fix the login".length);
});

it("keeps the trimmed title on Enter, and closes once", () => {
  const { input, onRename, onClose, press, blur } = renameField();
  input.value = "  Fix Safari  ";

  press("Enter");
  blur();

  expect(onRename).toHaveBeenCalledExactlyOnceWith("Fix Safari");
  expect(onClose).toHaveBeenCalledOnce();
});

it("keeps the title when the field loses the focus", () => {
  const { input, onRename, onClose, blur } = renameField();
  input.value = "Fix Safari";

  blur();

  expect(onRename).toHaveBeenCalledExactlyOnceWith("Fix Safari");
  expect(onClose).toHaveBeenCalledOnce();
});

it("drops what was typed on Escape, and keeps the key for itself", () => {
  const { input, onRename, onClose, press, blur } = renameField();
  input.value = "Fix Safari";

  expect(press("Escape").defaultPrevented).toBe(true);
  blur();

  expect(onRename).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledOnce();
});

it.each([
  ["blank", "   "],
  ["the same title", " Fix the login "],
])("renames nothing when the field holds %s", (_case, value) => {
  const { input, onRename, onClose, press } = renameField();
  input.value = value;

  press("Enter");

  expect(onRename).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledOnce();
});

it("ignores the other keys, and closes again once opened anew", () => {
  const { input, view, onRename, onClose, press, blur } = renameField();
  press("a");
  expect(onClose).not.toHaveBeenCalled();
  blur();

  view.rerender({ renaming: false });
  view.rerender({ renaming: true });
  input.value = "Fix Safari";
  press("Enter");

  expect(onRename).toHaveBeenCalledExactlyOnceWith("Fix Safari");
  expect(onClose).toHaveBeenCalledTimes(2);
});

it("compares with what the field held when it opened, not with a later title", () => {
  const { input, view, onRename, press } = renameField();
  press("Escape");

  input.value = "Login crash on Safari";
  view.rerender({ renaming: false });
  view.rerender({ renaming: true });
  press("Enter");

  expect(onRename).not.toHaveBeenCalled();
});

it("lets its owner take the focus once Enter has kept the title, and not on Escape", () => {
  const onRename = vi.fn();
  const focusAfterEnter = vi.fn(() => {
    expect(onRename).toHaveBeenCalledExactlyOnceWith("Fix Safari");
    return true;
  });
  const input = document.createElement("input");
  input.value = "Fix the login";
  document.body.append(input);
  const view = renderHook(
    ({ renaming }: { renaming: boolean }) =>
      useRenameField({
        renaming,
        onRename,
        onClose: () => undefined,
        focusAfterEnter,
      }),
    { initialProps: { renaming: false } },
  );
  const press = (key: string): void => {
    view.result.current.ref.current = input;
    view.rerender({ renaming: true });
    input.value = "Fix Safari";
    view.result.current.onKeyDown({
      key,
      currentTarget: input,
      preventDefault: () => undefined,
    } as unknown as React.KeyboardEvent<HTMLInputElement>);
    view.rerender({ renaming: false });
  };

  press("Escape");
  expect(focusAfterEnter).not.toHaveBeenCalled();
  input.value = "Fix the login";
  press("Enter");

  expect(focusAfterEnter).toHaveBeenCalledOnce();
});
