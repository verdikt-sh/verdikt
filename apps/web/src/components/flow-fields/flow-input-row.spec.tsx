import type { FlowInput } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { AGENTS } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { FlowInputRow } from "~/components/flow-fields/flow-input-row";
import { agentsQuery } from "~/lib/agent-queries";
import type { SkillCalling } from "~/lib/skill-tokens";

const NOTHING_SUGGESTED = {
  suggestions: [],
  loading: false,
  search: () => {},
};
const NO_SKILLS = {
  skills: [],
  outranked: [],
  folders: { project: [], personal: [] },
  loading: false,
  failed: false,
  reread: () => {},
};
const SLASH = { sign: "/", folders: { project: [], personal: [] } };
const NO_CALLS = { skills: [], reread: () => {}, calling: SLASH };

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
      flowLevel="project"
      suggested={NOTHING_SUGGESTED}
      skills={NO_SKILLS}
      called={NO_CALLS}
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

it("wraps a long text on several lines, takes a pasted line break as a space, and sends the form on ↵", () => {
  const onChange = vi.fn<(value: string) => void>();
  const onSubmit = vi.fn<(event: { preventDefault: () => void }) => void>(
    (event) => {
      event.preventDefault();
    },
  );
  render(
    <form onSubmit={onSubmit}>
      <FlowInputRow
        input={{ ...listInput(null), name: "goal", types: ["text"] }}
        value=""
        onChange={onChange}
        error={undefined}
        flowLevel="project"
        suggested={NOTHING_SUGGESTED}
        skills={NO_SKILLS}
        called={NO_CALLS}
        note={null}
      />
    </form>,
  );
  const goal = screen.getByLabelText(/^goal/u);
  expect(goal.tagName).toBe("TEXTAREA");

  fireEvent.change(goal, { target: { value: "one\ntwo" } });
  fireEvent.keyDown(goal, { key: "Enter" });

  expect(onChange).toHaveBeenLastCalledWith("one two");
  expect(onSubmit).toHaveBeenCalledOnce();
});

it("adds the variant typed on ↵ instead of launching", () => {
  const onChange = rowed(
    listInput([{ value: "careful", label: "careful", budget: null }]),
  );

  fireEvent.click(screen.getByRole("button", { name: "Add a variant" }));
  const typed = screen.getByRole("textbox", { name: "New variant value" });
  fireEvent.change(typed, { target: { value: "deep" } });
  fireEvent.keyDown(typed, { key: "Enter" });

  expect(screen.getByRole("checkbox", { name: "Run deep" })).toBeChecked();
  expect(onChange).toHaveBeenLastCalledWith('["careful","deep"]');
});

it("never sends the form from the buttons of a field, only changes the value", () => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  const onSubmit = vi.fn<(event: { preventDefault: () => void }) => void>(
    (event) => {
      event.preventDefault();
    },
  );
  const onChange = vi.fn<(value: string) => void>();
  const choice: FlowInput = {
    ...listInput(null),
    types: ["choice"],
    name: "tags",
    options: ["api", "web"],
    many: true,
  };
  const variants = listInput([
    { value: "careful", label: "careful", budget: null },
  ]);
  render(
    <form onSubmit={onSubmit}>
      {[choice, variants].map((input) => (
        <FlowInputRow
          key={input.name}
          input={input}
          value=""
          onChange={onChange}
          error={undefined}
          flowLevel="project"
          suggested={NOTHING_SUGGESTED}
          skills={NO_SKILLS}
          called={NO_CALLS}
          note={null}
        />
      ))}
    </form>,
  );

  fireEvent.click(screen.getByRole("button", { name: "api" }));
  fireEvent.click(screen.getByRole("button", { name: "Add a variant" }));
  fireEvent.change(screen.getByRole("textbox", { name: "New variant value" }), {
    target: { value: "deep" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));

  expect(onChange).toHaveBeenCalledWith("api");
  expect(onChange).toHaveBeenCalledWith('["careful","deep"]');
  expect(onSubmit).not.toHaveBeenCalled();
});

const TYPED = { ...listInput(null), name: "request", items: null };

const ADA = { value: "ada", label: "Ada" };

function typeSlashIn(
  input: FlowInput,
  calling: SkillCalling = SLASH,
): HTMLInputElement | HTMLTextAreaElement {
  const queryClient = new QueryClient();
  queryClient.setQueryData(agentsQuery().queryKey, { agents: AGENTS });
  render(
    <QueryClientProvider client={queryClient}>
      <FlowInputRow
        input={input}
        value="/"
        onChange={() => {}}
        error={undefined}
        flowLevel="project"
        suggested={{ ...NOTHING_SUGGESTED, suggestions: [ADA] }}
        skills={NO_SKILLS}
        called={{
          ...NO_CALLS,
          skills: [{ name: "tdd", description: null, level: "project" }],
          calling,
        }}
        note={null}
      />
    </QueryClientProvider>,
  );
  const field = screen.getByLabelText<HTMLInputElement>(/^request/u);
  act(() => {
    field.focus();
  });
  field.setSelectionRange(1, 1);
  fireEvent.select(field);
  fireEvent.click(field);
  return field;
}

it("lists the skills under a / in a prompt input", () => {
  const field = typeSlashIn({ ...TYPED, types: ["prompt"], required: true });

  expect(screen.getByRole("listbox", { name: "Skills" })).toHaveTextContent(
    "/tdd",
  );
  expect(field).toHaveAccessibleName(/^request/u);
  expect(field).toBeRequired();
});

it("offers the skills with the sign of the agent the field is given to", () => {
  typeSlashIn(
    { ...TYPED, types: ["prompt"] },
    { sign: "$", folders: { project: [".agents/skills"], personal: [] } },
  );

  expect(screen.getByRole("listbox", { name: "Skills" })).toHaveTextContent(
    "$tdd",
  );
});

it("lists no skill in a text input", () => {
  typeSlashIn({ ...TYPED, types: ["text"] });

  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
});

it.each([
  ["a prompt", { types: ["prompt"] }],
  ["a text with a suggest script", { types: ["text"], suggests: true }],
] as const)("lists nothing in a secret input, be it %s", (_what, input) => {
  const field = typeSlashIn({
    ...TYPED,
    ...input,
    types: [...input.types],
    secret: true,
  });

  expect(field).toHaveAttribute("type", "password");
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
});
