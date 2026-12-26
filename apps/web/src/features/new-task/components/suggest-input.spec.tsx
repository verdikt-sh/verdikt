import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";

import { SuggestInput } from "~/features/new-task/components/suggest-input";

const NAMES = [
  { value: "ada", label: "Ada (suggested)" },
  { value: "grace", label: "Grace (suggested)" },
  { value: "linus", label: "Linus (suggested)" },
];

const onSubmit = vi.fn<() => void>();
const onLeave = vi.fn<() => void>();
const search = vi.fn<(query: string) => void>();

function Form({
  type = "text",
  start,
  loading,
  names = NAMES,
}: {
  type?: "text" | "number";
  start: string;
  loading: boolean;
  names?: typeof NAMES;
}) {
  const [value, setValue] = useState(start);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label htmlFor="name">Name</label>
      <SuggestInput
        id="name"
        type={type}
        value={value}
        onChange={setValue}
        onEdited={undefined}
        suggested={{ suggestions: loading ? [] : names, loading, search }}
      />
      <button type="submit">Launch</button>
    </form>
  );
}

function open({
  start = "",
  loading = false,
}: { start?: string; loading?: boolean } = {}): HTMLInputElement {
  for (const call of [onSubmit, onLeave, search]) call.mockReset();
  render(<Form start={start} loading={loading} />);
  const field = screen.getByLabelText<HTMLInputElement>("Name");
  act(() => {
    field.focus();
  });
  return field;
}

function shown(): (string | null)[] {
  return screen.queryAllByRole("option").map((option) => option.textContent);
}

function highlighted(): string | null {
  return screen.queryByRole("option", { selected: true })?.textContent ?? null;
}

function press(field: HTMLElement, key: string): boolean {
  return fireEvent.keyDown(field, { key });
}

it("stays closed when the field takes the focus, and opens on a click with every value and none highlighted", () => {
  const field = open();

  expect(field).toHaveRole("combobox");
  expect(field).toHaveAttribute("aria-expanded", "false");
  expect(shown()).toEqual([]);
  expect(search).toHaveBeenLastCalledWith("");

  fireEvent.click(field);

  expect(field).toHaveAttribute("aria-expanded", "true");
  expect(field).toHaveAttribute(
    "aria-controls",
    screen.getByRole("listbox", { name: "Suggestions" }).id,
  );
  expect(shown()).toEqual(NAMES.map(({ label }) => label));
  expect(highlighted()).toBeNull();
});

it("filters on the label or the value as it is typed, asks for what is typed, and closes when nothing matches", () => {
  const field = open();

  fireEvent.change(field, { target: { value: "LI" } });
  expect(shown()).toEqual(["Linus (suggested)"]);
  expect(search).toHaveBeenLastCalledWith("LI");

  fireEvent.change(field, { target: { value: "nobody" } });
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  expect(field).toHaveAttribute("aria-expanded", "false");
});

it("chooses the highlighted value with Enter and starts nothing, then lets Enter submit once the list is closed", () => {
  const field = open();
  fireEvent.click(field);

  press(field, "ArrowDown");
  press(field, "ArrowDown");
  expect(highlighted()).toBe("Grace (suggested)");
  expect(field).toHaveAttribute(
    "aria-activedescendant",
    screen.getByRole("option", { selected: true }).id,
  );

  expect(press(field, "Enter")).toBe(false);
  expect(field).toHaveValue("grace");
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(press(field, "Enter")).toBe(true);
});

it("leaves Enter to the form while no value is highlighted", () => {
  const field = open();
  fireEvent.change(field, { target: { value: "li" } });

  expect(press(field, "Enter")).toBe(true);
  expect(field).toHaveValue("li");
});

it("opens with the arrows alone, and goes round the ends", () => {
  const field = open();

  press(field, "ArrowDown");
  expect(highlighted()).toBe("Ada (suggested)");
  press(field, "ArrowUp");
  expect(highlighted()).toBe("Linus (suggested)");
});

it("keeps the highlight on its value when a new answer comes in another order, and drops it with the value", () => {
  for (const call of [onSubmit, onLeave, search]) call.mockReset();
  const { rerender } = render(<Form start="" loading={false} />);
  const field = screen.getByLabelText<HTMLInputElement>("Name");
  fireEvent.click(field);
  press(field, "ArrowDown");
  expect(highlighted()).toBe("Ada (suggested)");

  rerender(<Form start="" loading={false} names={NAMES.toReversed()} />);
  expect(highlighted()).toBe("Ada (suggested)");

  rerender(<Form start="" loading={false} names={NAMES.slice(1)} />);
  expect(highlighted()).toBeNull();
});

it("keeps Enter from the form when an arrow asked for values that still load, and highlights the first one once there", () => {
  for (const call of [onSubmit, onLeave, search]) call.mockReset();
  const { rerender } = render(<Form start="" loading />);
  const field = screen.getByLabelText<HTMLInputElement>("Name");

  press(field, "ArrowDown");
  expect(press(field, "Enter")).toBe(false);

  rerender(<Form start="" loading={false} />);
  expect(highlighted()).toBe("Ada (suggested)");
});

it("closes with Esc, which it keeps for itself only while the list is open", () => {
  const field = open();
  fireEvent.click(field);

  expect(press(field, "Escape")).toBe(false);
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  expect(press(field, "Escape")).toBe(true);
});

it("puts the value clicked in the field, keeps the focus there, and shows every value again on the next click", () => {
  const field = open();
  fireEvent.click(field);
  const linus = screen.getByRole("option", { name: "Linus (suggested)" });

  expect(fireEvent.mouseDown(linus)).toBe(false);
  fireEvent.click(linus);

  expect(field).toHaveValue("linus");
  expect(field).toHaveFocus();
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

  fireEvent.click(field);
  expect(shown()).toHaveLength(NAMES.length);
});

it("shows every value on a click in a field that already holds one", () => {
  const field = open({ start: "ada" });
  fireEvent.click(field);
  expect(shown()).toHaveLength(NAMES.length);
});

it("closes when the field loses the focus", () => {
  const field = open();
  fireEvent.click(field);
  act(() => {
    field.blur();
  });
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
});

it("says that the suggestions load when a click comes before them, and Esc closes that too", () => {
  const field = open({ loading: true });
  expect(screen.queryByRole("status")).not.toBeInTheDocument();

  fireEvent.click(field);
  expect(screen.getByRole("status")).toHaveTextContent(
    "Loading the suggestions…",
  );

  expect(press(field, "Escape")).toBe(false);
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});
