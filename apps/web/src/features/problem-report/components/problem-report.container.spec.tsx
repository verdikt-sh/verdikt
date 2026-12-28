import { ORPCError } from "@orpc/client";
import type {
  CreatedIssue,
  Diagnostics,
  DiagnosticsInput,
  IssueFormLink,
  Preferences,
  RenderedSection,
  Report,
  ReportDraft,
  ReportDraftInput,
  ReportedFailure,
  ReportTracker,
  ReportType,
  ReportWriting,
} from "@repo/sdk";
import type { ProblemReportAsk } from "@repo/sdk/electron-bridge";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { resetStores } from "~/__tests__/resettable-stores";
import { preferencesShowing } from "~/__tests__/server-state";
import { ProblemReportContainer } from "~/features/problem-report/problem-report.container";
import { useProblemReportActions } from "~/hooks/use-problem-report";
import { askProblemReport } from "~/lib/problem-report-ask";

await import("~/features/problem-report/components/report-flow");

const SESSION = "0196a3c0-0000-7000-8000-000000000002";

const OTHER_SESSION = "0196a3c0-0000-7000-8000-000000000003";

const WORDS = "The list is empty after a restart.";

const EDITS_KEPT = /^Your edits to the issue are kept/u;

const CREATE = /^Create issue/u;
const BROWSER = /^Open in the browser$|^Open in the browser(?! instead)/u;

const ISSUE = {
  number: 288,
  url: "https://github.com/verdikt-sh/verdikt/issues/288",
};

const FORM =
  "https://github.com/verdikt-sh/verdikt/issues/new?template=bug.yml";

const host = vi.hoisted(() => ({
  platform: "darwin",
  ended: vi.fn<() => void>(),
  ask: null as ((ask: ProblemReportAsk) => void) | null,
  diagnostics: vi.fn<(input: DiagnosticsInput) => Promise<Diagnostics>>(),
  preferences: vi.fn<() => Promise<Preferences>>(),
  writing:
    vi.fn<
      (input: { draft: Report }, signal: AbortSignal) => Promise<ReportWriting>
    >(),
  writer: vi.fn<() => Promise<{ agent: string | null }>>(),
  draft: vi.fn<(input: ReportDraftInput) => Promise<ReportDraft>>(),
  tracker: vi.fn<() => Promise<ReportTracker>>(),
  create: vi.fn<(report: Report) => Promise<CreatedIssue>>(),
  browserUrl: vi.fn<(report: Report) => Promise<IssueFormLink>>(),
  openOutside: vi.fn<(url: string) => void>(),
  notify: vi.fn(),
  notifyWithAction:
    vi.fn<(code: string, options: { onAction: () => void }) => void>(),
  copy: vi.fn<(text: string) => Promise<void>>(),
}));

const WRITING_HEADINGS = {
  Bug: "Steps to reproduce",
  Feature: "What you propose",
};

const MARKER = "<!-- verdikt:from-app -->";

const POSTED: Report = {
  title: WORDS,
  type: "Bug",
  writer: null,
  sections: [
    { kind: "words", text: WORDS },
    { kind: "diagnostics", text: "DIAG" },
  ],
};

function wordsSection(text: string): RenderedSection {
  return {
    kind: "words",
    author: "user",
    headings: { Bug: "What happened", Feature: "What you are trying to do" },
    note: null,
    text,
  };
}

function diagnosticsSection(text: string): RenderedSection {
  return {
    kind: "diagnostics",
    author: "verdikt",
    headings: { Bug: "Diagnostics", Feature: "Diagnostics" },
    note: "_Added by Verdikt._",
    text,
  };
}

function draftOf(words: string, diagnostics: string | null): ReportDraft {
  return {
    title: words,
    type: "Bug",
    writer: null,
    sections: [
      wordsSection(words),
      ...(diagnostics === null ? [] : [diagnosticsSection(diagnostics)]),
    ],
    marker: MARKER,
    writingHeadings: WRITING_HEADINGS,
    hidden: [],
  };
}

vi.mock("zustand", () => import("~/__tests__/resettable-stores"));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    notify: host.notify,
    notifyFailure: failureNoticeOn(host.notify),
    notifyWithAction: host.notifyWithAction,
  };
});

vi.mock("~/lib/open-outside", () => ({ openOutside: host.openOutside }));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const watchWriting = (
    input: { draft: Report },
    { signal }: { signal: AbortSignal },
  ) => {
    const writing = {
      next: async () => ({
        done: false,
        value: await host.writing(input, signal),
      }),
      return: async () => {
        host.ended();
        return { done: true, value: undefined };
      },
      [Symbol.asyncIterator]: () => writing,
    };
    return writing;
  };
  const module = fakeHost(
    {
      preference: { get: host.preferences },
      problemReport: {
        diagnostics: host.diagnostics,
        draft: host.draft,
        writer: host.writer,
        tracker: host.tracker,
        create: host.create,
        browserUrl: host.browserUrl,
        watchWriting: watchWriting as never,
      },
    },
    {
      onProblemReportAsk: (listener) => {
        host.ask = listener;
        return () => {
          host.ask = null;
        };
      },
    },
  );
  Object.defineProperty(module, "hostPlatform", { get: () => host.platform });
  return module;
});

beforeEach(() => {
  resetStores();
  host.ask = null;
  host.platform = "darwin";
  host.ended.mockReset();
  host.notify.mockReset();
  host.preferences
    .mockReset()
    .mockResolvedValue({ ...preferencesShowing(null), reportWriter: "as-is" });
  host.writer.mockReset().mockResolvedValue({ agent: "claude" });
  host.writing.mockReset().mockReturnValue(new Promise(() => undefined));
  host.copy.mockReset().mockResolvedValue();
  host.diagnostics.mockReset().mockResolvedValue({ text: "DIAG", hidden: [] });
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: host.copy },
  });
  host.draft
    .mockReset()
    .mockImplementation(({ words, diagnostics }) =>
      Promise.resolve(draftOf(words, diagnostics)),
    );
  host.tracker.mockReset().mockResolvedValue({ signedIn: true });
  host.create.mockReset().mockResolvedValue(ISSUE);
  host.browserUrl
    .mockReset()
    .mockResolvedValue({ url: FORM, overflow: null, pasteUnder: null });
  host.openOutside.mockReset();
  host.notifyWithAction.mockReset();
});

async function showAt(path: string) {
  const root = createRootRoute({
    component: () => (
      <>
        <ProblemReportContainer />
        <Outlet />
      </>
    ),
  });
  const pageAt = (at: string) =>
    createRoute({
      getParentRoute: () => root,
      path: at,
      component: () => <main>Page</main>,
    });
  const router = createRouter({
    routeTree: root.addChildren([
      pageAt("/settings"),
      pageAt("/tasks/$taskId/sessions/$sessionId"),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await screen.findByRole("main");
  return view;
}

function fromHelpMenu(ask: ProblemReportAsk): void {
  act(() => {
    host.ask?.(ask);
  });
}

async function notified(): Promise<unknown> {
  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledOnce();
  });
  return host.notify.mock.lastCall?.[0];
}

it("copies the diagnostics asked from the Help menu, naming the screen by its pattern", async () => {
  await showAt(`/tasks/t1/sessions/${SESSION}`);
  fromHelpMenu("copy-diagnostics");

  expect(await notified()).toBe("DIAGNOSTICS.COPIED");
  expect(host.copy).toHaveBeenCalledExactlyOnceWith("DIAG");
  expect(host.diagnostics).toHaveBeenCalledExactlyOnceWith({
    sessionId: SESSION,
    failure: null,
    screen: "/tasks/$taskId/sessions/$sessionId",
  });
});

it("copies the diagnostics asked from the command menu, out of any session", async () => {
  await showAt("/settings");
  act(() => {
    askProblemReport("copy-diagnostics");
  });

  expect(await notified()).toBe("DIAGNOSTICS.COPIED");
  expect(host.diagnostics).toHaveBeenCalledExactlyOnceWith({
    sessionId: null,
    failure: null,
    screen: "/settings",
  });
});

it("gathers again each time", async () => {
  await showAt("/settings");
  fromHelpMenu("copy-diagnostics");
  await notified();
  fromHelpMenu("copy-diagnostics");

  await waitFor(() => {
    expect(host.diagnostics).toHaveBeenCalledTimes(2);
  });
});

it("says the diagnostics could not be gathered, and copies nothing", async () => {
  host.diagnostics.mockRejectedValue(new Error("down"));
  await showAt("/settings");
  fromHelpMenu("copy-diagnostics");

  expect(await notified()).toBe("DIAGNOSTICS.NOT_COPIED");
  expect(host.copy).not.toHaveBeenCalled();
});

it("says the clipboard refused", async () => {
  host.copy.mockRejectedValue(new Error("denied"));
  await showAt("/settings");
  fromHelpMenu("copy-diagnostics");

  expect(await notified()).toBe("DIAGNOSTICS.NOT_COPIED");
});

it("stops listening once gone", async () => {
  const { unmount } = await showAt("/settings");
  unmount();
  askProblemReport("copy-diagnostics");

  expect(host.ask).toBeNull();
  expect(host.diagnostics).not.toHaveBeenCalled();
});

async function described(words = WORDS) {
  const view = await showAt(`/tasks/t1/sessions/${SESSION}`);
  fromHelpMenu("report");
  const box = await screen.findByRole("textbox", { name: "What happened?" });
  if (words !== "") fireEvent.change(box, { target: { value: words } });
  return { ...view, box };
}

function press(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
}

async function reviewed() {
  const view = await described();
  press("Review");
  await screen.findByRole("textbox", { name: "Title" });
  return view;
}

async function reviewedAgain() {
  fromHelpMenu("report");
  await screen.findByRole("textbox", { name: "What happened?" });
  press("Review");
  await screen.findByRole("textbox", { name: "Title" });
}

function failureOf(code: string): ReportedFailure {
  return {
    code,
    requestId: "r1",
    procedure: "task.get",
    at: "2026-12-10T10:00:00.000Z",
  };
}

async function reviewedFrom(
  from: Parameters<typeof askProblemReport>[1],
): Promise<void> {
  act(() => {
    askProblemReport("report", from);
  });
  const box = await screen.findByRole<HTMLTextAreaElement>("textbox", {
    name: "What happened?",
  });
  if (box.value === "") fireEvent.change(box, { target: { value: WORDS } });
  press("Review");
  await screen.findByRole("textbox", { name: "Title" });
}

async function chooseType(type: ReportType): Promise<void> {
  fireEvent.keyDown(screen.getByRole("button", { name: /^Type: / }), {
    key: "Enter",
  });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: type }));
}

async function primary(name: RegExp) {
  const button = await screen.findByRole<HTMLButtonElement>("button", {
    name,
  });
  await waitFor(() => {
    expect(button).toBeEnabled();
  });
  return button;
}

function edit(name: string, value: string) {
  fireEvent.change(screen.getByRole("textbox", { name }), {
    target: { value },
  });
}

function withinScroll(): HTMLElement {
  return screen.getByRole("region", { name: "The issue" });
}

function shown(name: string): string {
  return screen.getByRole<HTMLTextAreaElement>("textbox", { name }).value;
}

describe("the report", () => {
  it("opens on an empty box it focuses, with Review off until something is written", async () => {
    const { box } = await described("");

    await waitFor(() => {
      expect(box).toHaveFocus();
    });
    const review = screen.getByRole<HTMLButtonElement>("button", {
      name: "Review",
    });
    expect(review).toBeDisabled();
    fireEvent.change(box, { target: { value: "   " } });
    expect(review).toBeDisabled();
    fireEvent.change(box, { target: { value: WORDS } });
    expect(review).toBeEnabled();
  });

  it("attaches the session and the failure, gathered as it opens", async () => {
    await showAt(`/tasks/t1/sessions/${SESSION}`);
    const failure = {
      code: "TASK.NOT_FOUND",
      requestId: "r1",
      procedure: "task.get",
      at: "2026-12-10T10:00:00.000Z",
    };
    act(() => {
      askProblemReport("report", { failure, anchor: new DOMRect(1, 2, 3, 4) });
    });

    await screen.findByRole("textbox", { name: "What happened?" });
    expect(host.diagnostics).toHaveBeenCalledExactlyOnceWith({
      sessionId: SESSION,
      failure,
      screen: "/tasks/$taskId/sessions/$sessionId",
    });
    fireEvent.click(await primary(/^View$/u));
    expect(screen.getByLabelText("Attached diagnostics")).toHaveTextContent(
      "DIAG",
    );
  });

  it("creates the issue it shows, edits included, and says so", async () => {
    await reviewed();
    edit("Title", "The list is empty");
    edit("What happened", "It is empty every time.");
    edit("Diagnostics", "DIAG, trimmed");
    fireEvent.click(await primary(CREATE));

    await waitFor(() => {
      expect(host.notifyWithAction).toHaveBeenCalledOnce();
    });
    expect(host.create).toHaveBeenCalledExactlyOnceWith({
      title: "The list is empty",
      type: "Bug",
      writer: null,
      sections: [
        { kind: "words", text: "It is empty every time." },
        { kind: "diagnostics", text: "DIAG, trimmed" },
      ],
    });
    const [code, options] = host.notifyWithAction.mock.calls[0] ?? [];
    expect(code).toBe("REPORT.CREATED");
    options?.onAction();
    expect(host.openOutside).toHaveBeenCalledExactlyOnceWith(ISSUE.url);
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("shows every line the issue will hold, its notes and its marker included", async () => {
    await reviewed();
    const dialog = within(screen.getByRole("dialog"));

    expect(dialog.getByText("_Added by Verdikt._")).toBeInTheDocument();
    expect(dialog.getByText("<!-- verdikt:from-app -->")).toBeInTheDocument();
    expect(
      dialog.getByRole("region", { name: "What happened" }),
    ).toBeInTheDocument();
    expect(
      dialog.getByRole("region", { name: "Diagnostics" }),
    ).toBeInTheDocument();
    expect(shown("What happened")).toBe(WORDS);
    expect(shown("Diagnostics")).toBe("DIAG");
  });

  it("turns into a feature, under that form's heading", async () => {
    await reviewed();
    fireEvent.keyDown(screen.getByRole("button", { name: "Type: Bug" }), {
      key: "Enter",
    });
    fireEvent.click(
      await screen.findByRole("menuitemradio", { name: "Feature" }),
    );
    await screen.findByRole("button", { name: "Type: Feature", hidden: true });
    expect(
      screen.getByRole("textbox", {
        name: "What you are trying to do",
        hidden: true,
      }),
    ).toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole("button", { name: CREATE, hidden: true }),
    );

    await waitFor(() => {
      expect(host.create).toHaveBeenCalledOnce();
    });
    expect(host.create.mock.lastCall?.[0]).toMatchObject({
      type: "Feature",
      writer: null,
      sections: [{ kind: "words" }, { kind: "diagnostics" }],
    });
  });

  it("creates one issue for a double click", async () => {
    await reviewed();
    const create = await primary(CREATE);
    act(() => {
      create.click();
      create.click();
    });

    await waitFor(() => {
      expect(host.notifyWithAction).toHaveBeenCalledOnce();
    });
    expect(host.create).toHaveBeenCalledOnce();
  });

  it.each([
    { platform: "darwin", chord: { metaKey: true }, other: { ctrlKey: true } },
    { platform: "linux", chord: { ctrlKey: true }, other: { metaKey: true } },
  ])(
    "creates on its own chord on $platform",
    async ({ platform, chord, other }) => {
      host.platform = platform;
      await reviewed();
      await primary(CREATE);
      const title = screen.getByRole("textbox", { name: "Title" });
      fireEvent.keyDown(title, { key: "Enter", code: "Enter", ...other });
      expect(host.create).not.toHaveBeenCalled();
      fireEvent.keyDown(title, { key: "Enter", code: "Enter", ...chord });

      await waitFor(() => {
        expect(host.create).toHaveBeenCalledOnce();
      });
    },
  );

  it("keeps a title on the issue", async () => {
    await reviewed();
    const create = await primary(CREATE);
    edit("Title", "  ");

    expect(create).toBeDisabled();
  });

  it.each([
    ["signed out", () => Promise.resolve({ signedIn: false })],
    ["unknown", () => Promise.reject(new Error("down"))],
  ])("opens the form in the browser when gh is %s", async (_, tracker) => {
    host.tracker.mockImplementation(tracker);
    await reviewed();
    fireEvent.click(await primary(BROWSER));

    expect(await notified()).toBe("REPORT.IN_BROWSER");
    expect(host.openOutside).toHaveBeenCalledExactlyOnceWith(FORM);
    expect(host.create).not.toHaveBeenCalled();
    expect(host.copy).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("copies what is too long for the form, and says where it goes", async () => {
    const overflow = "```\nDIAG\n```";
    const field = "Logs or screenshots";
    host.tracker.mockResolvedValue({ signedIn: false });
    host.browserUrl.mockResolvedValue({
      url: FORM,
      overflow,
      pasteUnder: field,
    });
    await reviewed();
    fireEvent.click(await primary(BROWSER));

    expect(await notified()).toBe("REPORT.IN_BROWSER_PASTE");
    expect(host.notify.mock.lastCall?.[1]).toEqual({ field });
    expect(host.copy).toHaveBeenCalledExactlyOnceWith(overflow);
    expect(host.openOutside).toHaveBeenCalledExactlyOnceWith(FORM);
  });

  it("stays put when the clipboard refuses what is too long", async () => {
    host.tracker.mockResolvedValue({ signedIn: false });
    host.browserUrl.mockResolvedValue({
      url: FORM,
      overflow: "LONG",
      pasteUnder: "Logs or screenshots",
    });
    host.copy.mockRejectedValue(new Error("denied"));
    await reviewed();
    fireEvent.click(await primary(BROWSER));

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't copy");
    expect(host.openOutside).not.toHaveBeenCalled();
  });

  it("keeps the dialog, with its text, when gh fails, and then goes on in the browser", async () => {
    host.create.mockRejectedValue(
      new ORPCError("PROBLEM_REPORT.GH_NOT_SIGNED_IN"),
    );
    await reviewed();
    edit("Title", "Still mine");
    fireEvent.click(await primary(CREATE));

    const refusal = await screen.findByRole("alert");
    expect(refusal).toHaveTextContent("not signed in");
    expect(withinScroll()).not.toContainElement(refusal);
    expect(shown("Title")).toBe("Still mine");
    press("Open in the browser instead");

    expect(await notified()).toBe("REPORT.IN_BROWSER");
    expect(host.browserUrl.mock.lastCall?.[0].title).toBe("Still mine");
  });

  it("sends again after a failure", async () => {
    host.create.mockRejectedValueOnce(new Error("offline"));
    await reviewed();
    fireEvent.click(await primary(CREATE));
    await screen.findByRole("alert");
    fireEvent.click(await primary(CREATE));

    await waitFor(() => {
      expect(host.notifyWithAction).toHaveBeenCalledOnce();
    });
    expect(host.create).toHaveBeenCalledTimes(2);
  });

  it("keeps the words on Back, as the dialog edited them, and once closed", async () => {
    await reviewed();
    edit("What happened", "Edited.");
    press("Back");
    const box = await screen.findByRole<HTMLTextAreaElement>("textbox", {
      name: "What happened?",
    });
    expect(box).toHaveValue("Edited.");

    press("Cancel");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    fromHelpMenu("report");
    const again = await screen.findByRole<HTMLTextAreaElement>("textbox", {
      name: "What happened?",
    });
    expect(again).toHaveValue("Edited.");
  });

  it("starts afresh after an issue was created", async () => {
    await reviewed();
    fireEvent.click(await primary(CREATE));
    await waitFor(() => {
      expect(host.notifyWithAction).toHaveBeenCalledOnce();
    });
    fromHelpMenu("report");

    const box = await screen.findByRole<HTMLTextAreaElement>("textbox", {
      name: "What happened?",
    });
    expect(box).toHaveValue("");
  });

  it("goes without the diagnostics when they cannot be gathered, and says so", async () => {
    host.diagnostics.mockRejectedValue(new Error("down"));
    await reviewed();

    expect(host.draft).toHaveBeenCalledExactlyOnceWith({
      words: WORDS,
      diagnostics: null,
    });
    expect(screen.getByRole("status")).toHaveTextContent(
      "could not be gathered",
    );
    await primary(CREATE);
  });

  it("says the diagnostics are missing when the draft left them out", async () => {
    host.draft.mockImplementation(({ words }) =>
      Promise.resolve(draftOf(words, null)),
    );
    await reviewed();

    expect(screen.getByRole("status")).toHaveTextContent(
      "could not be gathered",
    );
  });

  it("counts no value hidden in diagnostics the draft left out", async () => {
    host.diagnostics.mockResolvedValue({
      text: "DIAG",
      hidden: [
        { kind: "secret", value: null },
        { kind: "repo", value: "northwind" },
      ],
    });
    host.draft.mockImplementation(({ words }) =>
      Promise.resolve({
        ...draftOf(words, null),
        hidden: [{ kind: "email", value: "ada@northwind.dev" }],
      }),
    );
    await reviewed();

    expect(screen.getByText(/1 private value hidden/u)).toBeInTheDocument();
  });

  it("says the diagnostics are missing in the same words, before the review and in it", async () => {
    host.diagnostics.mockRejectedValue(new Error("down"));
    await described();
    const said =
      "The diagnostics could not be gathered, so the issue goes without them.";
    expect(await screen.findByText(said)).toBeInTheDocument();
    press("Review");
    await screen.findByRole("textbox", { name: "Title" });
    expect(screen.getByText(said)).toBeInTheDocument();
  });

  it("offers to go back when the draft cannot be prepared", async () => {
    host.draft.mockRejectedValue(new Error("down"));
    await described();
    press("Review");

    await screen.findByRole("alert");
    press("Back");
    expect(
      await screen.findByRole("textbox", { name: "What happened?" }),
    ).toBeInTheDocument();
  });

  it("shows what was hidden, but never a secret", async () => {
    host.diagnostics.mockResolvedValue({
      text: "DIAG",
      hidden: [
        { kind: "secret", value: null },
        { kind: "email", value: "ada@northwind.dev" },
      ],
    });
    host.draft.mockImplementation(({ words, diagnostics }) =>
      Promise.resolve({
        ...draftOf(words, diagnostics),
        hidden: [{ kind: "email", value: "ada@northwind.dev" }],
      }),
    );
    await reviewed();

    expect(screen.getByText(/2 private values hidden/u)).toBeInTheDocument();
    press("Show what was hidden");
    const list = screen.getByRole("region", { name: "Hidden values" });
    expect(list).toHaveTextContent("ada@northwind.dev");
    expect(list).toHaveTextContent("Never shown");
  });

  it("gives the focus back when the popover closes", async () => {
    await showAt("/settings");
    const before = document.createElement("button");
    document.body.append(before);
    before.focus();
    fromHelpMenu("report");
    const box = await screen.findByRole("textbox", { name: "What happened?" });
    await waitFor(() => {
      expect(box).toHaveFocus();
    });
    fireEvent.keyDown(box, { key: "Escape" });

    await waitFor(() => {
      expect(before).toHaveFocus();
    });
    before.remove();
  });

  it("gives the focus back to the element its opening names, gone from the focus or not", async () => {
    await showAt("/settings");
    const terminal = document.createElement("textarea");
    document.body.append(terminal);
    act(() => {
      askProblemReport("report", { opener: terminal });
    });
    const box = await screen.findByRole("textbox", { name: "What happened?" });
    await waitFor(() => {
      expect(box).toHaveFocus();
    });
    fireEvent.keyDown(box, { key: "Escape" });

    await waitFor(() => {
      expect(terminal).toHaveFocus();
    });
    terminal.remove();
  });

  it("gives the focus back to what had it first when it is asked for again while open", async () => {
    await showAt("/settings");
    const before = document.createElement("button");
    document.body.append(before);
    before.focus();
    fromHelpMenu("report");
    const box = await screen.findByRole("textbox", { name: "What happened?" });
    await waitFor(() => {
      expect(box).toHaveFocus();
    });
    fromHelpMenu("report");
    const again = await screen.findByRole("textbox", {
      name: "What happened?",
    });
    await waitFor(() => {
      expect(again).toHaveFocus();
    });
    fireEvent.keyDown(again, { key: "Escape" });

    await waitFor(() => {
      expect(before).toHaveFocus();
    });
    before.remove();
  });

  it("attaches the session its opening names rather than the one on screen", async () => {
    await showAt(`/tasks/t1/sessions/${SESSION}`);
    act(() => {
      askProblemReport("report", { sessionId: OTHER_SESSION });
    });

    await screen.findByRole("textbox", { name: "What happened?" });
    expect(host.diagnostics.mock.lastCall?.[0].sessionId).toBe(OTHER_SESSION);
  });

  it("holds the dialog while it sends, whatever tries to close it, and posts once", async () => {
    const held = Promise.withResolvers<CreatedIssue>();
    host.create.mockReturnValue(held.promise);
    await reviewed();
    fireEvent.click(await primary(CREATE));

    const dialog = screen.getByRole("dialog");
    fireEvent.keyDown(dialog, { key: "Escape" });
    fireEvent.pointerDown(document.body);
    fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });
    fromHelpMenu("report");
    expect(dialog).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Close" }),
    ).not.toBeInTheDocument();
    await act(async () => {
      held.resolve(ISSUE);
      await held.promise;
    });

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    fireEvent.keyDown(window, { key: "Enter", code: "Enter", metaKey: true });
    expect(host.create).toHaveBeenCalledOnce();
    expect(host.notifyWithAction).toHaveBeenCalledOnce();
  });

  it("can be closed again once sending failed", async () => {
    host.create.mockRejectedValue(new Error("offline"));
    await reviewed();
    fireEvent.click(await primary(CREATE));
    await screen.findByRole("alert");
    press("Close");

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("keeps the edits of the review once closed, until they are discarded", async () => {
    await reviewed();
    edit("Title", "Still mine");
    edit("Diagnostics", "Trimmed");
    press("Close");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    await reviewedAgain();
    expect(shown("Title")).toBe("Still mine");
    expect(shown("Diagnostics")).toBe("Trimmed");
    press("Back");
    await screen.findByRole("textbox", { name: "What happened?" });
    press("Discard them");
    expect(screen.queryByText(EDITS_KEPT)).not.toBeInTheDocument();
    press("Review");

    await screen.findByRole("textbox", { name: "Title" });
    expect(shown("Title")).toBe(WORDS);
    expect(shown("Diagnostics")).toBe("DIAG");
  });

  it("drafts the words again after the review edited them, keeping only the edits of what did not change", async () => {
    await reviewed();
    edit("Title", "Of the older words");
    edit("Diagnostics", "Trimmed");
    edit("What happened", "First.");
    press("Back");
    fireEvent.change(
      await screen.findByRole("textbox", { name: "What happened?" }),
      { target: { value: "Second." } },
    );
    press("Review");
    await screen.findByRole("textbox", { name: "Title" });

    expect(shown("What happened")).toBe("Second.");
    expect(shown("Title")).toBe("Second.");
    expect(shown("Diagnostics")).toBe("Trimmed");
  });

  it("drops what came with a failure when another one is reported", async () => {
    await showAt(`/tasks/t1/sessions/${SESSION}`);
    await reviewedFrom({ failure: failureOf("TASK.NOT_FOUND") });
    edit("Title", "The first");
    edit("What happened", "About the first.");
    edit("Diagnostics", "Lines of the first");
    host.diagnostics.mockResolvedValue({ text: "SECOND", hidden: [] });
    act(() => {
      askProblemReport("report", { failure: failureOf("EXPORT.FAILED") });
    });
    const box = await screen.findByRole("textbox", { name: "What happened?" });
    expect(box).toHaveValue("");
    expect(screen.queryByText(EDITS_KEPT)).not.toBeInTheDocument();
    fireEvent.change(box, { target: { value: "About the second." } });
    press("Review");
    await screen.findByRole("textbox", { name: "Title" });
    fireEvent.click(await primary(CREATE));

    await waitFor(() => {
      expect(host.create).toHaveBeenCalledExactlyOnceWith({
        title: "About the second.",
        type: "Bug",
        writer: null,
        sections: [
          { kind: "words", text: "About the second." },
          { kind: "diagnostics", text: "SECOND" },
        ],
      });
    });
  });

  it("keeps the edits when the same failure is reported again", async () => {
    await showAt(`/tasks/t1/sessions/${SESSION}`);
    await reviewedFrom({ failure: failureOf("TASK.NOT_FOUND") });
    edit("Title", "Still mine");
    press("Close");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    await reviewedFrom({ failure: failureOf("TASK.NOT_FOUND") });

    expect(shown("Title")).toBe("Still mine");
  });

  it("drops the edits when another session is reported, but keeps words no report went with", async () => {
    await showAt(`/tasks/t1/sessions/${SESSION}`);
    await reviewedFrom({ sessionId: SESSION });
    edit("Title", "Of the first session");
    edit("Diagnostics", "Of the first session");
    press("Close");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    act(() => {
      askProblemReport("report", { sessionId: OTHER_SESSION });
    });
    const box = await screen.findByRole("textbox", { name: "What happened?" });
    expect(box).toHaveValue(WORDS);
    press("Review");
    await screen.findByRole("textbox", { name: "Title" });

    expect(shown("Title")).toBe(WORDS);
    expect(shown("Diagnostics")).toBe("DIAG");
  });

  it("drops an edit of diagnostics gathered again since", async () => {
    await reviewed();
    edit("Title", "Still mine");
    edit("Diagnostics", "Trimmed");
    press("Close");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    host.diagnostics.mockResolvedValue({ text: "LATER", hidden: [] });
    await reviewedAgain();

    expect(shown("Title")).toBe("Still mine");
    expect(shown("Diagnostics")).toBe("LATER");
  });

  it("drops a type chosen for other words", async () => {
    await reviewed();
    await chooseType("Feature");
    press("Back");
    fireEvent.change(
      await screen.findByRole("textbox", { name: "What happened?" }),
      { target: { value: "Other words." } },
    );
    press("Review");
    await screen.findByRole("textbox", { name: "Title" });

    expect(
      screen.getByRole("button", { name: "Type: Bug" }),
    ).toBeInTheDocument();
  });

  it.each([
    ["back", () => Promise.resolve()],
    [
      "closed",
      async () => {
        press("Cancel");
        await waitFor(() => {
          expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        });
        fromHelpMenu("report");
        await screen.findByRole("textbox", { name: "What happened?" });
      },
    ],
  ])("prepares the draft again once %s after a failure", async (_, leave) => {
    host.draft.mockRejectedValueOnce(new Error("down"));
    await described();
    press("Review");
    await screen.findByRole("alert");
    press("Back");
    await screen.findByRole("textbox", { name: "What happened?" });
    await leave();
    press("Review");

    expect(await screen.findByRole("textbox", { name: "Title" })).toHaveValue(
      WORDS,
    );
    expect(host.draft).toHaveBeenCalledTimes(2);
  });

  it("is done once the issue is created, even when saying so fails", async () => {
    const said = vi.spyOn(console, "error").mockReturnValue(undefined);
    host.notifyWithAction.mockImplementation(() => {
      throw new Error("no toaster");
    });
    await reviewed();
    fireEvent.click(await primary(CREATE));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(host.create).toHaveBeenCalledOnce();
    expect(said).toHaveBeenCalledOnce();
    fromHelpMenu("report");
    expect(
      await screen.findByRole("textbox", { name: "What happened?" }),
    ).toHaveValue("");
    said.mockRestore();
  });

  it("can be sent again when the browser cannot be opened", async () => {
    host.tracker.mockResolvedValue({ signedIn: false });
    host.openOutside.mockImplementationOnce(() => {
      throw new Error("blocked");
    });
    await reviewed();
    fireEvent.click(await primary(BROWSER));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't prepare the form",
    );
    fireEvent.click(await primary(BROWSER));

    await waitFor(() => {
      expect(host.notify).toHaveBeenCalledExactlyOnceWith("REPORT.IN_BROWSER");
    });
    expect(host.openOutside).toHaveBeenCalledTimes(2);
  });

  it("forgets the edits once the issue is created", async () => {
    await reviewed();
    edit("Title", "Once");
    fireEvent.click(await primary(CREATE));
    await waitFor(() => {
      expect(host.notifyWithAction).toHaveBeenCalledOnce();
    });
    fromHelpMenu("report");
    fireEvent.change(
      await screen.findByRole("textbox", { name: "What happened?" }),
      { target: { value: "Another." } },
    );
    press("Review");
    await screen.findByRole("textbox", { name: "Title" });

    expect(shown("Title")).toBe("Another.");
  });

  it("gives the focus back when the review closes", async () => {
    const before = document.createElement("button");
    document.body.append(before);
    before.focus();
    await reviewed();
    fireEvent.keyDown(screen.getByRole("dialog"), {
      key: "Escape",
    });

    await waitFor(() => {
      expect(before).toHaveFocus();
    });
    before.remove();
  });
});

const DUPLICATE = {
  number: 213,
  title: "Sessions list empty after update",
  url: "https://github.com/verdikt-sh/verdikt/issues/213",
  among: "open-issues" as const,
};

const STEPS = "1. Restart.\n\nExpected: the list.";

const WRITTEN: Extract<ReportWriting, { kind: "written" }> = {
  kind: "written",
  draft: {
    title: "The sessions list is empty after a restart",
    type: "Bug",
    writer: "Claude",
    sections: [
      wordsSection(WORDS),
      {
        kind: "writing",
        author: "agent",
        headings: WRITING_HEADINGS,
        note: "_Added by Claude._",
        text: STEPS,
      },
      {
        kind: "duplicates",
        author: "agent",
        headings: {
          Bug: "Possible duplicates",
          Feature: "Possible duplicates",
        },
        note: "_Added by Claude._",
        text: "- #213",
      },
      diagnosticsSection("DIAG"),
    ],
    marker: MARKER,
  },
  hidden: [{ kind: "email", value: "ada@northwind.dev" }],
  duplicates: [DUPLICATE],
  searched: true,
};

function draftWithoutDuplicates() {
  return {
    ...WRITTEN.draft,
    sections: WRITTEN.draft.sections.filter(
      ({ kind }) => kind !== "duplicates",
    ),
  };
}

function prefer(chosen: Partial<Preferences>): void {
  host.preferences.mockResolvedValue({
    ...preferencesShowing(null),
    ...chosen,
  });
}

function heldWriting(): (writing: ReportWriting) => Promise<void> {
  const held = Promise.withResolvers<ReportWriting>();
  host.writing.mockReturnValue(held.promise);
  return async (writing) => {
    await act(async () => {
      held.resolve(writing);
      await held.promise;
    });
  };
}

async function reviewedByAgent() {
  await described();
  await screen.findByRole("button", { name: "Send as is" });
  press("Review");
  await screen.findByRole("textbox", { name: "Title" });
}

describe("the report an agent writes", () => {
  beforeEach(() => {
    prefer({});
  });

  it("writes by default, for this report until the writer is changed", async () => {
    await described();

    await screen.findByText("Claude, from your text");
    press("Send as is");
    expect(screen.getByText("Sent as you wrote it.")).toBeInTheDocument();
    press("Review");
    await primary(CREATE);
    expect(host.writing).not.toHaveBeenCalled();
    expect(shown("Title")).toBe(WORDS);
  });

  it("offers no writer and sends the words when no installed agent can write", async () => {
    host.writer.mockResolvedValue({ agent: null });
    await described();
    await waitFor(() => {
      expect(host.writer).toHaveBeenCalled();
    });

    expect(
      screen.queryByRole("button", { name: /write it$|^Send as is$/u }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/from your text/u)).not.toBeInTheDocument();
    press("Review");
    await primary(CREATE);
    expect(host.writing).not.toHaveBeenCalled();
  });

  it("lets an agent write one report when the setting says as is", async () => {
    prefer({ reportWriter: "as-is" });
    host.writing.mockResolvedValue(WRITTEN);
    await described();
    fireEvent.click(await primary(/^Let Claude write it$/u));
    press("Review");

    expect(
      await screen.findByRole("textbox", { name: "Steps to reproduce" }),
    ).toHaveValue(STEPS);
  });

  it("shows the words at once, waits for the agent, then posts what both wrote", async () => {
    const write = heldWriting();
    await reviewedByAgent();

    expect(shown("What happened")).toBe(WORDS);
    expect(shown("Diagnostics")).toBe("DIAG");
    expect(screen.getByText("Claude is writing…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: CREATE })).toBeDisabled();
    await write(WRITTEN);
    await screen.findByRole("textbox", { name: "Steps to reproduce" });

    expect(shown("Title")).toBe("The sessions list is empty after a restart");
    expect(shown("Steps to reproduce")).toBe(STEPS);
    expect(screen.getAllByText("_Added by Claude._")).toHaveLength(2);
    expect(screen.getByText(/1 private value hidden/u)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /#213/u })).toHaveAttribute(
      "href",
      DUPLICATE.url,
    );
    fireEvent.click(await primary(CREATE));
    await waitFor(() => {
      expect(host.create).toHaveBeenCalledOnce();
    });
    expect(host.writing.mock.calls[0]?.[0]).toEqual({
      draft: POSTED,
    });
    expect(host.create.mock.lastCall?.[0]).toEqual({
      title: "The sessions list is empty after a restart",
      type: "Bug",
      writer: "Claude",
      sections: [
        { kind: "words", text: WORDS },
        { kind: "writing", text: STEPS },
        { kind: "duplicates", text: "- #213" },
        { kind: "diagnostics", text: "DIAG" },
      ],
    });
  });

  it("drops the duplicates the user removes", async () => {
    host.writing.mockResolvedValue(WRITTEN);
    await reviewedByAgent();
    await screen.findByRole("link", { name: /#213/u });
    press("Remove possible duplicates");
    fireEvent.click(await primary(CREATE));

    await waitFor(() => {
      expect(host.create).toHaveBeenCalledOnce();
    });
    expect(
      host.create.mock.lastCall?.[0].sections.map(({ kind }) => kind),
    ).toEqual(["words", "writing", "diagnostics"]);
  });

  it("never writes over what the user edited while it wrote", async () => {
    const write = heldWriting();
    await reviewedByAgent();
    edit("Title", "My title");
    edit("What happened", "My words.");
    edit("Diagnostics", "Mine");
    await write(WRITTEN);
    await screen.findByRole("textbox", { name: "Steps to reproduce" });

    expect(shown("Title")).toBe("My title");
    expect(shown("What happened")).toBe("My words.");
    expect(shown("Diagnostics")).toBe("Mine");
    expect(shown("Steps to reproduce")).toBe(STEPS);
  });

  it("drops an edit of what the agent wrote once it writes again", async () => {
    host.writing.mockResolvedValueOnce(WRITTEN);
    host.writing.mockResolvedValueOnce({
      ...WRITTEN,
      draft: {
        ...WRITTEN.draft,
        sections: WRITTEN.draft.sections.map((section) =>
          section.kind === "diagnostics" || section.kind === "words"
            ? section
            : { ...section, text: `${section.text} Again.` },
        ),
      },
    });
    await reviewedByAgent();
    await screen.findByRole("textbox", { name: "Steps to reproduce" });
    edit("Steps to reproduce", "Mine, over the first.");
    edit("Diagnostics", "Trimmed");
    press("Remove possible duplicates");
    press("Back");
    await screen.findByRole("textbox", { name: "What happened?" });
    press("Review");
    await screen.findByRole("textbox", { name: "Steps to reproduce" });

    expect(shown("Steps to reproduce")).toBe(`${STEPS} Again.`);
    expect(shown("Diagnostics")).toBe("Trimmed");
    expect(screen.getByRole("link", { name: /#213/u })).toBeInTheDocument();
  });

  it("keeps an edit begun while the agent wrote and finished after", async () => {
    const write = heldWriting();
    await reviewedByAgent();
    edit("Title", "My");
    await write(WRITTEN);
    await screen.findByRole("textbox", { name: "Steps to reproduce" });
    edit("Title", "My title");

    expect(shown("Title")).toBe("My title");
  });

  it("keeps the type the user chose while it wrote", async () => {
    const write = heldWriting();
    await reviewedByAgent();
    await chooseType("Feature");
    await write(WRITTEN);

    expect(
      await screen.findByRole("textbox", {
        name: "What you propose",
        hidden: true,
      }),
    ).toHaveValue(STEPS);
    expect(
      screen.getByRole("button", { name: "Type: Feature", hidden: true }),
    ).toBeInTheDocument();
  });

  it("stops waiting on Send as is, and posts the words alone", async () => {
    heldWriting();
    await reviewedByAgent();
    press("Send as is");

    await waitFor(() => {
      expect(host.ended).toHaveBeenCalled();
    });
    expect(screen.queryByText("Claude is writing…")).not.toBeInTheDocument();
    fireEvent.click(await primary(CREATE));
    await waitFor(() => {
      expect(host.create).toHaveBeenCalledExactlyOnceWith(POSTED);
    });
  });

  it.each([
    [
      "closes",
      () => {
        fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
      },
    ],
    [
      "goes back",
      () => {
        press("Back");
      },
    ],
  ])("cancels the writing when the review %s", async (_, leave) => {
    heldWriting();
    await reviewedByAgent();
    await waitFor(() => {
      expect(host.writing).toHaveBeenCalledOnce();
    });
    leave();

    await waitFor(() => {
      expect(host.ended).toHaveBeenCalled();
    });
  });

  it.each([
    ["is unavailable", () => Promise.resolve({ kind: "unavailable" as const })],
    ["is cut off", () => Promise.reject(new Error("down"))],
  ])("keeps the words when the agent %s, and says so", async (_, writing) => {
    host.writing.mockImplementation(writing);
    await reviewedByAgent();

    expect(
      await screen.findByText(/Claude couldn't write it/u),
    ).toBeInTheDocument();
    expect(withinScroll()).not.toHaveTextContent("couldn't write it");
    fireEvent.click(await primary(CREATE));
    await waitFor(() => {
      expect(host.create).toHaveBeenCalledExactlyOnceWith(POSTED);
    });
  });

  it("says when the duplicates could not be looked for", async () => {
    host.writing.mockResolvedValue({
      ...WRITTEN,
      draft: draftWithoutDuplicates(),
      duplicates: [],
      searched: false,
    });
    await reviewedByAgent();

    expect(
      await screen.findByText(/duplicates were not searched/u),
    ).toBeInTheDocument();
  });
});

it("opens with exactly the report a question asks to publish", async () => {
  let review: ReturnType<typeof useProblemReportActions>["review"] | null =
    null;
  function Asker() {
    review = useProblemReportActions().review;
    return null;
  }
  const toSession = vi.fn();
  await showAt("/settings");
  render(<Asker />);
  const report: Report = {
    title: "It closed",
    type: "Bug",
    writer: null,
    sections: [{ kind: "words", text: "It closed on its own." }],
  };

  act(() => {
    review?.({
      questionId: SESSION,
      report,
      asker: "Claude",
      opener: null,
      toSession,
    });
  });
  expect(await screen.findByText("written by Claude")).toBeInTheDocument();
  expect(screen.queryByText("your words")).not.toBeInTheDocument();
  expect(screen.getByText("This can't be undone.")).toBeInTheDocument();
  fireEvent.click(await screen.findByRole("button", { name: CREATE }));

  await waitFor(() => {
    expect(host.create).toHaveBeenCalledExactlyOnceWith(report);
  });
  expect(host.diagnostics).not.toHaveBeenCalled();
  expect(screen.queryByText(/diagnostics/iu)).not.toBeInTheDocument();
  await waitFor(() => {
    expect(toSession).toHaveBeenCalledTimes(1);
  });
});

it("finishes in the browser when the setting turns gh off, signed in or not", async () => {
  prefer({ reportWriter: "as-is", reportPostsWithGh: false });
  await reviewed();

  await primary(BROWSER);
  expect(
    screen.queryByText(/Sign in with gh auth login/u),
  ).not.toBeInTheDocument();
  expect(screen.getByText(/turned off in Settings/u)).toBeInTheDocument();
});

it.each([
  [true, /recent logs and actions/u],
  [false, /recent logs, with/u],
])(
  "says whether the recent actions are attached: %s",
  async (attaches, text) => {
    prefer({ reportAttachesActions: attaches });
    await described();

    expect(await screen.findByText(text)).toBeInTheDocument();
  },
);
