import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { AccountNameField } from "~/features/settings/components/account-name-field";

function renderField() {
  const onRename = vi.fn<(name: string) => void>();
  render(<AccountNameField name="Alex Martin" onRename={onRename} />);
  return {
    onRename,
    field: screen.getByRole("textbox", { name: "Your name" }),
  };
}

it("renames the account, without the spaces around, when the field is left", () => {
  const { field, onRename } = renderField();

  fireEvent.change(field, { target: { value: "  Alex M.  " } });
  fireEvent.blur(field);

  expect(onRename).toHaveBeenCalledExactlyOnceWith("Alex M.");
  expect(field).toHaveValue("Alex M.");
});

it.each([
  ["an empty name", "   "],
  ["the same name", "Alex Martin "],
])("keeps the name, without renaming, for %s", (_case, typed) => {
  const { field, onRename } = renderField();

  fireEvent.change(field, { target: { value: typed } });
  fireEvent.blur(field);

  expect(onRename).not.toHaveBeenCalled();
  expect(field).toHaveValue("Alex Martin");
});

it("renames once on Enter", () => {
  const { field, onRename } = renderField();
  field.focus();

  fireEvent.change(field, { target: { value: "Alex M." } });
  fireEvent.keyDown(field, { key: "Enter" });

  expect(onRename).toHaveBeenCalledExactlyOnceWith("Alex M.");
});

it("puts the name back on Escape, without renaming", () => {
  const { field, onRename } = renderField();
  field.focus();

  fireEvent.change(field, { target: { value: "Someone else" } });
  fireEvent.keyDown(field, { key: "Escape" });

  expect(onRename).not.toHaveBeenCalled();
  expect(field).toHaveValue("Alex Martin");
});
