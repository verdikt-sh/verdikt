import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { type ComponentProps, createRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { toolQuestion, trustAsk } from "~/__tests__/tools";
import {
  type ToolAnswer,
  ToolQuestionDialog,
} from "~/features/tools/components/tool-question-dialog";

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost();
});

const NO = { answer: "no", keepWhileEditing: false, secret: null };

const YES = { answer: "yes", keepWhileEditing: false, secret: null };

const FLOW = {
  kind: "flow",
  taskId: "one",
  runId: "run",
  stepSeq: 2,
  attempt: 0,
  flow: "client-report",
} as const;

let clock = 0;

beforeEach(() => {
  clock = 0;
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  for (const size of ["clientHeight", "clientWidth"] as const) {
    vi.spyOn(HTMLElement.prototype, size, "get").mockReturnValue(800);
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Props = ComponentProps<typeof ToolQuestionDialog>;

function ask(question: Props["question"], more: Partial<Props> = {}) {
  const onAnswer = vi.fn<(answer: ToolAnswer) => void>();
  const dialog = (props: Partial<Props> = {}) => (
    <ToolQuestionDialog
      question={question}
      repoName="platform"
      answering={false}
      changedMeanwhile={false}
      notSaved={null}
      focusWithoutOpener={createRef()}
      onAnswer={onAnswer}
      {...more}
      {...props}
    />
  );
  const view = render(dialog());
  clock += 1000;
  return {
    onAnswer,
    user: userEvent.setup(),
    again: (props: Partial<Props>) => {
      view.rerender(dialog(props));
    },
  };
}

function button(name: RegExp | string): HTMLElement {
  return screen.getByRole("button", { name });
}

it("shows the script of a new tool, what it gets and what else is trusted, and keeps trusting it while the agent edits it", async () => {
  const { user, onAnswer } = ask(
    toolQuestion(
      trustAsk({ secrets: ["A_KEY", "B_KEY"], helpers: ["clients/_api.py"] }),
    ),
  );
  const dialog = screen.getByRole("dialog", {
    name: "Trust the new tool clients/add?",
  });
  expect(dialog).toHaveAccessibleDescription(
    "Claude wrote it in this task, so it was not there at launch.",
  );
  expect(dialog).toHaveTextContent("clients/add.pyNew2 lines");
  expect(
    within(dialog).getByRole("region", { name: "clients/add.py" }),
  ).toHaveTextContent("print(1)print(2)");
  expect(dialog).not.toHaveTextContent("--- clients/add.py");
  expect(dialog).not.toHaveTextContent("It loads files outside");
  expect(within(dialog).getByText("A_KEY, B_KEY")).toBeVisible();
  expect(within(dialog).getByText("clients/_api.py")).toBeVisible();

  await user.click(button(/^Trust and run/u));

  expect(onAnswer).toHaveBeenLastCalledWith({ ...YES, keepWhileEditing: true });
  await user.click(
    screen.getByRole("checkbox", {
      name: "Keep trusting it while Claude edits it in this task",
    }),
  );
  await user.click(button(/^Trust and run/u));
  expect(onAnswer).toHaveBeenLastCalledWith(YES);
});

it.each(["new", "changed"] as const)(
  "says that a %s tool loads files the trust does not cover",
  (trust) => {
    ask(toolQuestion(trustAsk({ trust, loadsOutside: true })));
    expect(
      screen.getByText(
        "It loads files outside .verdikt/tools, which this does not cover.",
      ),
    ).toBeVisible();
  },
);

it("shows the diff of a changed tool, and does not offer to keep trusting it to a step", async () => {
  const { user, onAnswer } = ask(
    toolQuestion(
      trustAsk({
        trust: "changed",
        changedInTask: false,
        changedBy: "Sam",
        mayKeep: false,
        diff: {
          added: 1,
          removed: 0,
          files: ["clients/_api.py"],
          lines: [
            { change: "same", before: 1, after: 1, text: "print(1)" },
            { change: "added", before: null, after: 2, text: "print(2)" },
          ],
        },
      }),
      { caller: FLOW, by: "/client-report" },
    ),
  );
  const dialog = screen.getByRole("dialog", {
    name: "Trust the changed tool clients/add?",
  });
  expect(dialog).toHaveAccessibleDescription(
    "Sam changed it, and you have not trusted it yet.",
  );
  expect(dialog).toHaveTextContent(/In clients\/_api\.py\s*clients\/add\.py/u);
  expect(
    within(dialog).getByRole("region", { name: "Changes to clients/add.py" }),
  ).toHaveTextContent("print(2)");
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();

  await user.keyboard("{Meta>}{Enter}{/Meta}");

  expect(onAnswer.mock.calls).toEqual([[YES]]);
});

it("says that the text is a new version, and takes no press meant for the old one", async () => {
  const before = toolQuestion(trustAsk());
  const { user, onAnswer, again } = ask(before);
  again({
    question: {
      ...before,
      id: "0190a4c0-0000-7000-8000-0000000000d2",
      ask: trustAsk({ content: "--- clients/add.py\nprint(3)\n" }),
    },
    changedMeanwhile: true,
  });
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Its file changed, so nothing ran. This is the new version.",
  );
  expect(screen.getByText("print(3)")).toBeVisible();

  await user.click(button(/^Trust and run/u));
  expect(onAnswer).not.toHaveBeenCalled();

  clock += 1000;
  await user.click(button(/^Trust and run/u));
  expect(onAnswer).toHaveBeenCalledOnce();
});

it("shows the values of a call that asks each time", async () => {
  const { user, onAnswer } = ask(
    toolQuestion(
      {
        kind: "confirm",
        confirm: "always",
        by: "step",
        given: {
          values: { name: ["Vega"], env: ["production"], tag: ["a", "b"] },
          arguments: [],
        },
        defaults: ["env", "tag"],
      },
      { caller: FLOW, by: "/client-report" },
    ),
  );
  const dialog = screen.getByRole("dialog", {
    name: "/client-report wants to run clients/add",
  });
  expect(dialog).toHaveAccessibleDescription("Add a client to the list.");
  expect(dialog).toHaveTextContent(
    "nameVegaenvproduction defaulttaga b default",
  );
  expect(dialog).toHaveTextContent("This step asks before each run.");
  await user.click(button(/^Run/u));
  expect(onAnswer.mock.calls).toEqual([[YES]]);
});

it("allows a tool that asks once for the whole task, and Escape says no", async () => {
  const { user, onAnswer } = ask(
    toolQuestion(
      {
        kind: "confirm",
        confirm: "once",
        by: "tool",
        given: { values: {}, arguments: ["out/nova.json"] },
        defaults: [],
      },
      { description: null },
    ),
  );
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveAccessibleDescription(
    "It says nothing about what it does.",
  );
  expect(dialog).toHaveTextContent("argumentsout/nova.json");
  expect(dialog).toHaveTextContent("This tool asks once per task.");
  expect(button(/^Allow for this task/u)).toBeEnabled();
  expect(button("Don't run")).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(onAnswer.mock.calls).toEqual([[NO]]);
});

it("takes a missing secret, and says in the dialog why it was not saved", async () => {
  const { user, onAnswer, again } = ask(
    toolQuestion({
      kind: "secret",
      secret: "REPORTS_TOKEN",
      lookedIn: ["settings", "env-file"],
      envFileUnreadable: false,
    }),
  );
  const dialog = screen.getByRole("dialog", {
    name: "clients/add needs REPORTS_TOKEN",
  });
  expect(dialog).toHaveAccessibleDescription(
    "Not in Settings › Secrets, nor in the .env of platform",
  );
  const field = within(dialog).getByLabelText("REPORTS_TOKEN");
  expect(field).toHaveFocus();
  expect(button(/^Save and run/u)).toBeDisabled();
  await user.keyboard("{Meta>}{Enter}{/Meta}");
  expect(onAnswer).not.toHaveBeenCalled();

  await user.type(field, " short ");
  await user.keyboard("{Meta>}{Enter}{/Meta}");
  expect(onAnswer.mock.calls).toEqual([[{ ...YES, secret: "short" }]]);

  again({ answering: true });
  expect(button(/^Save and run/u)).toBeDisabled();
  expect(field).toHaveAttribute("readonly");
  again({ notSaved: "Too short." });
  expect(field).toHaveAccessibleDescription("Too short.");
  expect(field).toBeInvalid();
  expect(field).toHaveValue(" short ");
  expect(field).toHaveFocus();
});
