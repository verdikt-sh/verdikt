import type {
  AnswerToolQuestionInput,
  ToolQuestion,
  ToolQuestionAnswered,
  ToolQuestions,
} from "@repo/sdk";
import { QueryClient } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { renderAt } from "~/__tests__/render-at";
import { toolQuestion, toolRepoId, trustAsk } from "~/__tests__/tools";
import { ToolQuestionContainer } from "~/features/tools/tool-question.container";

const host = vi.hoisted(() => ({
  lists: null as ReadableStreamDefaultController<ToolQuestions> | null,
  answer:
    vi.fn<(input: AnswerToolQuestionInput) => Promise<ToolQuestionAnswered>>(),
  notify: vi.fn<(code: string, values?: Record<string, string>) => void>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    notify: host.notify,
    notifyFailure: failureNoticeOn(host.notify),
  };
});

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    tool: {
      watchQuestions: () => Promise.resolve(questionLists() as never),
      answer: (input) => host.answer(input),
    },
    repo: {
      list: () =>
        Promise.resolve({
          repos: [
            {
              id: toolRepoId("platform"),
              name: "platform",
              firstName: "platform",
              root: "/code/platform",
              startBranch: null,
            },
          ],
        }),
    },
  });
});

const CONFIRM = {
  kind: "confirm",
  confirm: "always",
  by: "tool",
  given: { values: { name: ["Vega"] }, arguments: [] },
  defaults: [],
} satisfies ToolQuestion["ask"];

const SECRET = {
  kind: "secret",
  secret: "REPORTS_TOKEN",
  lookedIn: ["settings", "env-file"],
  envFileUnreadable: false,
} satisfies ToolQuestion["ask"];

const TRUST = toolQuestion(trustAsk(), { id: "trust" });

const FIRST = toolQuestion(CONFIRM, { id: "first", name: "clients/add" });

const SECOND = toolQuestion(CONFIRM, {
  id: "second",
  callId: "other",
  askedAt: "2026-11-02T11:00:00.000Z",
  name: "reports/publish",
});

const ADD = "Claude wants to run clients/add";

const PUBLISH = "Claude wants to run reports/publish";

let clock = 0;

async function* questionLists() {
  const lists = new ReadableStream<ToolQuestions>({
    start: (controller) => {
      host.lists = controller;
    },
  });
  yield* lists;
}

beforeEach(() => {
  clock = 0;
  host.lists = null;
  host.answer.mockReset();
  host.notify.mockReset();
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  for (const size of ["clientHeight", "clientWidth"] as const) {
    vi.spyOn(HTMLElement.prototype, size, "get").mockReturnValue(800);
  }
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function send(...questions: ToolQuestion[]): Promise<void> {
  await waitFor(() => {
    expect(host.lists).not.toBeNull();
  });
  await act(async () => {
    host.lists?.enqueue({ questions });
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

function open(at = "/tasks/one/sessions/two", queryClient = new QueryClient()) {
  renderAt({
    path: at.startsWith("/tasks/")
      ? at.replace("one", "$taskId")
      : at.replace(/\?.*$/u, ""),
    at,
    queryClient,
    screen: (
      <>
        <button type="button">Terminal</button>
        <ToolQuestionContainer />
      </>
    ),
  });
  return userEvent.setup();
}

function answersKept(queryClient: QueryClient): unknown[] {
  return queryClient
    .getMutationCache()
    .getAll()
    .map(({ state }) => state.variables);
}

async function shown(name: string): Promise<HTMLElement> {
  const dialog = await screen.findByRole("dialog", { name });
  clock += 1000;
  return dialog;
}

function button(name: RegExp | string): HTMLElement {
  return screen.getByRole("button", { name });
}

function answered(
  outcome: ToolQuestionAnswered["outcome"],
  notSaved: ToolQuestionAnswered["notSaved"] = null,
): ToolQuestionAnswered {
  return { outcome, notSaved };
}

it.each(["/tasks/one", "/tasks/one/sessions/two", "/tasks/one/steps/3"])(
  "asks on %s, a screen of the task",
  async (at) => {
    open(at);
    await send(FIRST);
    expect(await shown(ADD)).toBeVisible();
  },
);

it.each(["/tasks/other", "/flows/tools"])(
  "opens nothing on %s, away from the task",
  async (at) => {
    if (at === "/tasks/other") {
      renderAt({
        path: "/tasks/$taskId",
        at,
        queryClient: new QueryClient(),
        screen: <ToolQuestionContainer />,
      });
    } else {
      open(at);
    }
    await send(FIRST);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  },
);

it("asks on the page of the conversation its agent works in, and on no other", async () => {
  const elsewhere = toolQuestion(CONFIRM, { id: "third", taskId: "two" });
  open("/flows/tools/edit/clients/add?conversation=one");
  await send(FIRST, elsewhere);
  expect(await shown(ADD)).toBeVisible();
  await send(elsewhere);
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

it("asks one question at a time, the oldest first, and shows the next one before the host replies", async () => {
  host.answer.mockReturnValue(new Promise(() => undefined));
  const user = open();
  await send(SECOND, FIRST);
  await shown(ADD);
  expect(screen.getAllByRole("dialog")).toHaveLength(1);

  await user.click(button(/^Run/u));

  await shown(PUBLISH);
  expect(screen.queryByRole("dialog", { name: ADD })).not.toBeInTheDocument();
  expect(host.answer.mock.calls).toEqual([
    [
      {
        questionId: "first",
        answer: "yes",
        keepWhileEditing: false,
        secret: null,
      },
    ],
  ]);
});

it("answers once on a double click, and leaves the next question alone", async () => {
  host.answer.mockReturnValue(new Promise(() => undefined));
  const user = open();
  await send(TRUST, SECOND);
  await shown("Trust the new tool clients/add?");

  await user.dblClick(button(/^Trust and run/u));

  await waitFor(() => {
    expect(button(/^Trust and run/u)).toBeDisabled();
  });
  await user.keyboard("{Escape}");
  expect(host.answer).toHaveBeenCalledOnce();
  expect(screen.getByRole("dialog")).toHaveAccessibleName(
    "Trust the new tool clients/add?",
  );
});

it("keeps the dialog when the file changed, with the new text, and says so", async () => {
  const reply = Promise.withResolvers<ToolQuestionAnswered>();
  host.answer.mockReturnValueOnce(reply.promise);
  const user = open();
  await send(TRUST);
  const dialog = await shown("Trust the new tool clients/add?");
  await user.click(button(/^Trust and run/u));

  await act(async () => {
    reply.resolve(answered("changed"));
    await reply.promise;
  });
  await send();
  expect(dialog).toBeVisible();
  expect(button(/^Trust and run/u)).toBeDisabled();

  await send({
    ...TRUST,
    id: "again",
    ask: trustAsk({ content: "--- clients/add.py\nnew()\n" }),
  });
  expect(await screen.findByText("new()")).toBeVisible();
  expect(dialog).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Its file changed, so nothing ran. This is the new version.",
  );

  clock += 1000;
  host.answer.mockResolvedValueOnce(answered("done"));
  await user.click(button(/^Trust and run/u));
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(host.answer).toHaveBeenLastCalledWith(
    expect.objectContaining({ questionId: "again" }),
  );
});

it("closes the dialog of a changed file when its new text never comes", async () => {
  host.answer.mockResolvedValueOnce(answered("changed"));
  const user = open();
  await send(TRUST);
  await shown("Trust the new tool clients/add?");
  await user.click(button(/^Trust and run/u));
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

it("says that a tool was no longer waiting when a yes comes too late", async () => {
  host.answer.mockResolvedValueOnce(answered("gone"));
  const user = open();
  await send(FIRST);
  await shown(ADD);
  await user.click(button(/^Run/u));

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("TOOL.QUESTION_GONE", {
      tool: "clients/add",
    });
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("does not say that the tool did not run when a typed secret comes too late", async () => {
  host.answer.mockResolvedValueOnce(answered("gone"));
  const user = open();
  await send(toolQuestion(SECRET, { id: "secret" }));
  await shown("clients/add needs REPORTS_TOKEN");
  await user.type(screen.getByLabelText("REPORTS_TOKEN"), "typed-secret");
  await user.click(button(/^Save and run/u));

  await waitFor(() => {
    expect(host.notify.mock.calls).toEqual([
      ["TOOL.SECRET_NOT_KEPT", { tool: "clients/add" }],
    ]);
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("closes a question the host withdrew", async () => {
  open();
  await send(FIRST);
  await shown(ADD);
  await send();
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(host.answer).not.toHaveBeenCalled();
});

it("says in the dialog why a secret was not saved, then takes another", async () => {
  host.answer
    .mockResolvedValueOnce(
      answered("not-saved", { state: "refused", refusal: "short" }),
    )
    .mockResolvedValueOnce(answered("done"));
  const user = open();
  await send(toolQuestion(SECRET, { id: "secret" }));
  const dialog = await shown("clients/add needs REPORTS_TOKEN");
  await waitFor(() => {
    expect(dialog).toHaveAccessibleDescription(
      "Not in Settings › Secrets, nor in the .env of platform",
    );
  });
  const field = screen.getByLabelText("REPORTS_TOKEN");
  await user.type(field, "abc");
  await user.click(button(/^Save and run/u));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Use at least 8 characters",
  );
  expect(field).toHaveValue("abc");
  await user.type(field, "defgh");
  await user.click(button(/^Save and run/u));
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(host.answer).toHaveBeenLastCalledWith(
    expect.objectContaining({ secret: "abcdefgh" }),
  );
});

it.each([
  ["saved", () => Promise.resolve(answered("done"))],
  [
    "refused",
    () =>
      Promise.resolve(
        answered("not-saved", { state: "refused", refusal: "short" }),
      ),
  ],
  ["lost", () => Promise.reject(new Error("lost"))],
])("keeps nothing of a typed secret once it is %s", async (_end, reply) => {
  const sent = Promise.withResolvers<undefined>();
  host.answer.mockImplementationOnce(() => sent.promise.then(reply));
  const queryClient = new QueryClient();
  const user = open(undefined, queryClient);
  await send(toolQuestion(SECRET, { id: "secret" }));
  await shown("clients/add needs REPORTS_TOKEN");
  await user.type(screen.getByLabelText("REPORTS_TOKEN"), "typed-secret");
  await user.click(button(/^Save and run/u));
  await waitFor(() => {
    expect(button(/^Save and run/u)).toBeDisabled();
  });

  sent.resolve(undefined);

  await waitFor(() => {
    expect(answersKept(queryClient)).toEqual([]);
  });
  expect(
    JSON.stringify(
      queryClient
        .getQueryCache()
        .getAll()
        .map(({ state }) => state),
    ),
  ).not.toContain("typed-secret");
});

it("still holds back an answered question when the answer before it settles", async () => {
  const first = Promise.withResolvers<ToolQuestionAnswered>();
  const second = Promise.withResolvers<ToolQuestionAnswered>();
  host.answer
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  const queryClient = new QueryClient();
  const user = open(undefined, queryClient);
  await send(FIRST, SECOND);
  await shown(ADD);
  await user.click(button(/^Run/u));
  await shown(PUBLISH);
  await user.click(button(/^Run/u));

  first.resolve(answered("done"));
  await waitFor(() => {
    expect(answersKept(queryClient)).toHaveLength(1);
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  second.resolve(answered("done"));
  await waitFor(() => {
    expect(answersKept(queryClient)).toEqual([]);
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("asks again when the answer did not reach the host", async () => {
  host.answer.mockRejectedValueOnce(new Error("lost"));
  const user = open();
  await send(FIRST);
  await shown(ADD);
  await user.click(button("Don't run"));
  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("TOOL.NOT_ANSWERED", {
      tool: "clients/add",
    });
  });
  expect(await shown(ADD)).toBeVisible();
});

it("gives the focus back to the screen after two questions in a row", async () => {
  host.answer.mockResolvedValue(answered("done"));
  const user = open();
  const terminal = await screen.findByRole("button", { name: "Terminal" });
  terminal.focus();
  await send(FIRST, SECOND);
  await shown(ADD);
  await user.click(button(/^Run/u));
  await shown(PUBLISH);
  await user.click(button(/^Run/u));
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  await waitFor(() => {
    expect(terminal).toHaveFocus();
  });
});
