import type { FlowInput } from "@repo/sdk";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { FlowInputRow } from "~/features/new-task/components/flow-input-row";

function listInput(
  items: FlowInput["items"],
  budget: FlowInput["budget"] = null,
): FlowInput {
  return {
    name: "variants",
    types: ["list"],
    required: false,
    default: null,
    label: null,
    description: null,
    options: [],
    many: false,
    min: null,
    max: null,
    suggests: false,
    strict: false,
    secret: false,
    items,
    budget,
  };
}

function rowed(input: FlowInput) {
  const onChange = vi.fn<(value: string) => void>();
  render(
    <FlowInputRow
      input={input}
      value=""
      onChange={onChange}
      error={undefined}
      suggestions={[]}
      onAsk={() => {}}
      note={null}
    />,
  );
  return onChange;
}

it("lists the variants of a JSON list checked, by their keys, and sends only the checked ones", () => {
  const onChange = rowed(
    listInput([
      { value: { label: "careful" }, label: "careful", budget: null },
      {
        value: { label: "terse", model: "haiku" },
        label: "terse",
        budget: null,
      },
    ]),
  );
  const table = screen.getByRole("region", { name: "Variants" });

  expect(
    within(table)
      .getAllByRole("columnheader")
      .map((one) => one.textContent),
  ).toEqual(["Run", "label", "model", "Result"]);
  expect(screen.getByRole("checkbox", { name: "Run careful" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "Run terse" })).toBeChecked();

  fireEvent.click(screen.getByRole("checkbox", { name: "Run careful" }));

  expect(onChange).toHaveBeenLastCalledWith(
    '[{"label":"terse","model":"haiku"}]',
  );
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
});

it("adds a variant to a text list, checked, and sends it with the others", () => {
  const onChange = rowed(
    listInput([
      { value: "careful", label: "careful", budget: null },
      { value: "terse", label: "terse", budget: null },
    ]),
  );

  fireEvent.click(screen.getByRole("button", { name: "Add a variant" }));
  fireEvent.change(screen.getByRole("textbox", { name: "New variant value" }), {
    target: { value: "deep" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));

  expect(screen.getByRole("checkbox", { name: "Run deep" })).toBeChecked();
  expect(onChange).toHaveBeenLastCalledWith('["careful","terse","deep"]');
});

it("sends an empty list once every variant is unchecked", () => {
  const onChange = rowed(
    listInput([{ value: "careful", label: "careful", budget: null }]),
  );

  fireEvent.click(screen.getByRole("checkbox", { name: "Run careful" }));

  expect(onChange).toHaveBeenLastCalledWith("[]");
});

it("says a budget every variant shares once, in its header, and never a count of tokens used", () => {
  const each = { minutes: 30, tokens: 400_000 };
  rowed(
    listInput(
      [
        { value: "careful", label: "careful", budget: each },
        { value: "terse", label: "terse", budget: each },
      ],
      each,
    ),
  );
  const table = screen.getByRole("region", { name: "Variants" });

  expect(within(table).getByText("each: 30 min, 400k tokens")).toBeVisible();
  expect(
    within(table)
      .getAllByRole("columnheader")
      .map((one) => one.textContent),
  ).toEqual(["Run", "value", "Result"]);
  expect(within(table).getAllByText(/tokens/u)).toHaveLength(1);
});

it("gives each variant its own budget in a column when they differ, without the budget field of the item", () => {
  rowed(
    listInput(
      [
        {
          value: { label: "careful", budget: { minutes: 30 } },
          label: "careful",
          budget: { minutes: 30, tokens: null },
        },
        {
          value: { label: "terse", model: "haiku" },
          label: "terse",
          budget: null,
        },
      ],
      null,
    ),
  );
  const table = screen.getByRole("region", { name: "Variants" });

  expect(
    within(table)
      .getAllByRole("columnheader")
      .map((one) => one.textContent),
  ).toEqual(["Run", "label", "model", "budget", "Result"]);
  expect(
    within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getAllByRole("cell")[3]?.textContent),
  ).toEqual(["30 min", "no budget"]);
});
