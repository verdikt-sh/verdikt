import type {
  RunToolInput,
  SecretSet,
  SetSecretInput,
  ToolCall,
  ToolCallChange,
  ToolCallDetail,
  ToolDetail,
  ToolGroups,
  ToolRunAnswer,
  ToolSummary,
} from "@repo/sdk";
import { QueryClient } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { renderAt } from "~/__tests__/render-at";
import {
  toolCall,
  toolDetail,
  toolGroups,
  toolInput,
  toolRepoId,
  toolSummary,
} from "~/__tests__/tools";
import { HeaderSlotProvider } from "~/components/app-shell/header-slot";
import { RightPanelShown } from "~/components/app-shell/panel-slot";
import { ToolDetailContainer } from "~/features/tools/tool-detail.container";
import { toolGroupsQuery, toolQuery } from "~/lib/tool-queries";

const host = vi.hoisted(() => ({
  groups: vi.fn<() => Promise<ToolGroups>>(),
  get: vi.fn<() => Promise<ToolDetail>>(),
  calls: vi.fn<() => Promise<{ calls: ToolCall[] }>>(),
  run: vi.fn<(input: RunToolInput) => Promise<ToolRunAnswer>>(),
  watchCall:
    vi.fn<
      (input: {
        callId: string;
        after: number;
      }) => AsyncGenerator<ToolCallChange>
    >(),
  stop: vi.fn<(input: { callId: string }) => Promise<null>>(),
  files: vi.fn<() => Promise<{ files: string[]; truncated: boolean }>>(),
  set: vi.fn<(input: SetSecretInput) => Promise<SecretSet>>(),
  notify: vi.fn<(code: string) => void>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    notify: host.notify,
    notifyFailure: failureNoticeOn(host.notify),
    notifySaveRefused: host.notify,
  };
});

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    tool: {
      groups: () => host.groups(),
      get: () => host.get(),
      calls: () => host.calls(),
      run: (input) => host.run(input),
      watchCall: (input) => Promise.resolve(host.watchCall(input)) as never,
      stop: (input) => host.stop(input),
      files: () => host.files(),
    },
    flowSecret: {
      list: () => Promise.reject(new Error("not read")),
      set: (input) => host.set(input),
    },
  });
});

const PLATFORM = toolRepoId("platform");

const ADD = toolSummary({
  name: "clients/add",
  inputs: [
    toolInput("name"),
    toolInput("report", { type: "file", required: false }),
  ],
});

const CALL = toolCall({
  name: ADD.name,
  given: {
    values: { name: ["Nova"] },
    arguments: [],
    masked: { values: [], arguments: false },
  },
});

const RUNNING = toolCall({
  ...CALL,
  status: "running",
  ending: null,
  exitCode: null,
  endedAt: null,
  outputs: null,
});

const MISSING = { name: "MY_KEY", found: "missing", ready: false } as const;

function show(tool: ToolSummary, more: Partial<ToolDetail> = {}) {
  host.groups.mockResolvedValue(toolGroups({ platform: [tool] }));
  host.get.mockResolvedValue(toolDetail(tool, more));
}

function changeOf(
  call: ToolCallDetail,
  { lines = [], from = 0 }: { lines?: string[]; from?: number } = {},
): ToolCallChange {
  return {
    call,
    lines: lines.map((text, index) => ({
      n: from + index,
      stream: "err",
      text,
    })),
    dropped: 0,
    next: from + lines.length,
  };
}

async function* streamOf(...changes: ToolCallChange[]) {
  yield* changes;
}

async function* streamUntil(
  first: ToolCallChange,
  last: Promise<ToolCallChange>,
) {
  yield first;
  yield await last;
}

function open({ panelShown = true }: { panelShown?: boolean } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { unmount } = renderAt({
    path: "/flows/tools/$",
    at: `/flows/tools/${ADD.name}`,
    queryClient,
    screen: (
      <RightPanelShown value={panelShown}>
        <HeaderSlotProvider>
          <ToolDetailContainer />
        </HeaderSlotProvider>
      </RightPanelShown>
    ),
  });
  const reread = (groups: ToolGroups, detail: ToolDetail | null): void => {
    host.groups.mockResolvedValue(groups);
    act(() => {
      queryClient.setQueryData(toolGroupsQuery().queryKey, groups);
      queryClient.setQueryData(
        toolQuery({ repoId: PLATFORM, name: ADD.name }).queryKey,
        detail,
      );
    });
  };
  return { unmount, reread, user: userEvent.setup() };
}

function runsUntilTold(): () => Promise<void> {
  const end = Promise.withResolvers<ToolCallChange>();
  host.watchCall.mockImplementation(() =>
    streamUntil(changeOf(RUNNING), end.promise),
  );
  return async () => {
    end.resolve(changeOf(CALL));
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("Passed");
    });
  };
}

async function runButton(name: RegExp): Promise<HTMLElement> {
  const button = await screen.findByRole("button", { name });
  await waitFor(() => {
    expect(button).toBeEnabled();
  });
  return button;
}

beforeEach(() => {
  for (const mock of Object.values(host)) mock.mockReset();
  show(ADD);
  host.calls.mockResolvedValue({ calls: [] });
  host.run.mockResolvedValue({ answer: { kind: "started", callId: CALL.id } });
  host.watchCall.mockImplementation(() => streamOf(changeOf(CALL)));
  host.stop.mockResolvedValue(null);
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  Element.prototype.scrollIntoView = vi.fn<() => void>();
  for (const size of ["clientHeight", "clientWidth"] as const) {
    vi.spyOn(HTMLElement.prototype, size, "get").mockReturnValue(800);
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("runs a trusted tool with what is typed, and shows what it gave", async () => {
  host.watchCall.mockImplementation(() =>
    streamOf(
      changeOf(RUNNING, { lines: ["asking"] }),
      changeOf({
        ...CALL,
        outputs: [
          { name: "id", value: "cl_204", isText: true, isCut: false },
          { name: "count", value: "3", isText: false, isCut: false },
        ],
      }),
    ),
  );
  const { user } = open();
  await user.type(await screen.findByRole("textbox", { name: "name" }), "Nova");
  await user.click(await runButton(/^Run/));

  const result = await screen.findByRole("region", { name: /^Result/ });
  await waitFor(() => {
    expect(result).toHaveTextContent("Passed");
  });
  expect(result).toHaveTextContent("idcl_204");
  expect(result).toHaveTextContent("count3");
  expect(
    within(result).getByRole("button", { name: "Copy the result as JSON" }),
  ).toBeVisible();
  expect(host.run).toHaveBeenCalledWith({
    repoId: PLATFORM,
    name: "clients/add",
    shown: { level: "project", fingerprint: "one" },
    trusts: false,
    given: { values: { name: ["Nova"] }, arguments: [] },
  });
  expect(await runButton(/^Run/)).toBeVisible();
});

it("runs once for a double press, and again at once when a value changed", async () => {
  host.watchCall.mockImplementation(() => streamOf(changeOf(CALL)));
  vi.spyOn(performance, "now").mockReturnValue(1000);
  const { user } = open();
  const name = await screen.findByRole("textbox", { name: "name" });
  await user.type(name, "Nova");
  await user.click(await runButton(/^Run/));
  await screen.findByRole("region", { name: /^Result/ });
  await user.click(await runButton(/^Run/));
  expect(host.run).toHaveBeenCalledTimes(1);

  const next = { ...CALL, id: "second-call" };
  host.run.mockResolvedValue({ answer: { kind: "started", callId: next.id } });
  host.watchCall.mockImplementation(() => streamOf(changeOf(next)));
  await user.type(name, "s{Enter}");
  expect(host.run).toHaveBeenCalledTimes(2);
  expect(await runButton(/^Run/)).toBeVisible();
});

it("runs again at once with the values of an earlier run", async () => {
  host.calls.mockResolvedValue({ calls: [CALL] });
  vi.spyOn(performance, "now").mockReturnValue(1000);
  const { user } = open();
  const name = await screen.findByRole("textbox", { name: "name" });
  await user.type(name, "Other");
  await user.click(await runButton(/^Run/));
  await screen.findByRole("region", { name: /^Result/ });

  const runs = await screen.findByRole("list", { name: "Last runs" });
  await user.click(within(runs).getByRole("button", { name: /You/ }));
  expect(name).toHaveValue("Nova");
  const next = { ...CALL, id: "second-call" };
  host.run.mockResolvedValue({ answer: { kind: "started", callId: next.id } });
  host.watchCall.mockImplementation(() => streamOf(changeOf(next)));
  await user.click(await runButton(/^Run/));
  expect(host.run).toHaveBeenCalledTimes(2);
  expect(await runButton(/^Run/)).toBeVisible();
});

it("says which field is wrong and runs nothing", async () => {
  const { user } = open();
  await user.click(await runButton(/^Run/));

  expect(await screen.findByText("The tool needs name.")).toBeVisible();
  expect(screen.getByRole("textbox", { name: "name" })).toHaveFocus();
  expect(host.run).not.toHaveBeenCalled();
});

it("trusts the version on screen when it runs a new tool, and shows the new one when the file changed", async () => {
  show({ ...ADD, trust: "new", inputs: [] });
  host.run.mockResolvedValue({ answer: { kind: "changed" } });
  const { user } = open();
  await user.click(await runButton(/^Trust and run/));

  expect(
    await screen.findByText(/^Its file changed, so nothing ran/),
  ).toBeVisible();
  expect(host.run).toHaveBeenCalledWith(
    expect.objectContaining({
      shown: { level: "project", fingerprint: "one" },
      trusts: true,
    }),
  );
  await waitFor(() => {
    expect(host.get).toHaveBeenCalledTimes(2);
  });
  expect(host.watchCall).not.toHaveBeenCalled();
});

it("stops a run, with its log live", async () => {
  const end = Promise.withResolvers<ToolCallChange>();
  host.watchCall.mockImplementation(() =>
    streamUntil(changeOf(RUNNING, { lines: ["page 1"] }), end.promise),
  );
  show({ ...ADD, inputs: [] });
  const { user } = open();
  await user.click(await runButton(/^Run/));

  await user.click(await screen.findByRole("button", { name: "Log" }));
  expect(await screen.findByRole("log")).toHaveTextContent("page 1");
  const pressedAt = performance.now();
  vi.spyOn(performance, "now").mockReturnValue(pressedAt + 1000);
  await user.click(screen.getByRole("button", { name: "Stop" }));
  await waitFor(() => {
    expect(host.stop).toHaveBeenCalledWith({ callId: CALL.id });
  });
  end.resolve(
    changeOf(
      { ...RUNNING, status: "failed", ending: "stopped", failure: "Stopped" },
      { lines: ["page 2"], from: 1 },
    ),
  );

  expect(await runButton(/^Run/)).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("Stopped");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByRole("log")).toHaveTextContent("page 1page 2");
});

it("finds a run still going on the way back to the page, with what was typed", async () => {
  host.watchCall.mockImplementation(() =>
    streamUntil(changeOf(RUNNING), new Promise(() => undefined)),
  );
  const first = open();
  await first.user.type(
    await screen.findByRole("textbox", { name: "name" }),
    "Nova",
  );
  await first.user.click(await runButton(/^Run/));
  await screen.findByRole("button", { name: "Stop" });
  await waitFor(() => {
    expect(host.watchCall).toHaveBeenCalledOnce();
  });
  first.unmount();
  host.watchCall.mockImplementation(() => streamOf(changeOf(CALL)));
  open();

  expect(await screen.findByRole("textbox", { name: "name" })).toHaveValue(
    "Nova",
  );
  await waitFor(() => {
    expect(screen.getByRole("status")).toHaveTextContent("Passed");
  });
});

it("follows a run of the user that another window left going", async () => {
  host.calls.mockResolvedValue({ calls: [RUNNING] });
  host.watchCall.mockImplementation(() =>
    streamUntil(changeOf(RUNNING), new Promise(() => undefined)),
  );
  open();

  expect(await screen.findByRole("button", { name: "Stop" })).toBeVisible();
  expect(screen.getByRole("textbox", { name: "name" })).toHaveValue("Nova");
});

it("shows an earlier run again, with its values in the form and why it failed", async () => {
  host.calls.mockResolvedValue({ calls: [CALL] });
  host.watchCall.mockImplementation(() =>
    streamOf(
      changeOf({ ...CALL, status: "failed", failure: "No client\nExit 2" }),
    ),
  );
  const { user } = open();
  const runs = await screen.findByRole("list", { name: "Last runs" });
  await user.click(within(runs).getByRole("button", { name: /You/ }));

  expect(await screen.findByRole("alert")).toHaveTextContent("No client");
  expect(screen.getByRole("textbox", { name: "name" })).toHaveValue("Nova");
  expect(within(runs).getByRole("button", { name: /You/ })).toHaveAttribute(
    "aria-current",
    "true",
  );
});

it("saves a missing key, then runs", async () => {
  show(
    { ...ADD, inputs: [], secrets: ["MY_KEY"], trust: "new" },
    { foundSecrets: [MISSING] },
  );
  host.set.mockResolvedValue({ state: "set", refusal: null });
  const { user } = open();
  const key = await screen.findByLabelText(/^MY_KEY/);
  expect(key).toHaveAccessibleDescription(
    "Not in Settings › Secrets, nor in the .env of platform",
  );
  expect(
    screen.getByRole("button", { name: /^Save, trust and run/ }),
  ).toBeDisabled();
  await user.type(key, "a long value");
  await user.click(await runButton(/^Save, trust and run/));

  await waitFor(() => {
    expect(host.run).toHaveBeenCalledOnce();
  });
  expect(host.set).toHaveBeenCalledWith({
    from: { space: null },
    name: "MY_KEY",
    value: "a long value",
    flows: null,
    tools: [],
  });
});

it("runs nothing when the key is refused", async () => {
  show(
    { ...ADD, inputs: [], secrets: ["MY_KEY"] },
    { foundSecrets: [MISSING] },
  );
  const { user } = open();
  await user.type(await screen.findByLabelText(/^MY_KEY/), "short");
  await user.click(await runButton(/^Save and run/));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "A secret holds at least 8 characters",
  );
  expect(host.run).not.toHaveBeenCalled();
});

it("says where each key comes from", async () => {
  show(
    { ...ADD, secrets: ["A_KEY", "B_KEY"] },
    {
      runsIn: "~",
      foundSecrets: [
        { name: "A_KEY", found: "device", ready: true },
        { name: "B_KEY", found: "env-file", ready: true },
      ],
    },
  );
  open();

  expect(await screen.findByText("Runs in your home folder")).toBeVisible();
  expect(screen.getByText("A_KEY comes from Settings › Secrets")).toBeVisible();
  expect(screen.getByText("B_KEY comes from .env")).toBeVisible();
});

it("picks a file of the repository", async () => {
  host.files.mockResolvedValue({
    files: ["docs/plan.md", "out/nova.json"],
    truncated: false,
  });
  const { user } = open();
  await user.click(await screen.findByRole("button", { name: "Pick a file" }));
  await user.type(await screen.findByRole("combobox"), "nova");
  await user.click(
    await screen.findByRole("option", { name: "out/nova.json" }),
  );

  expect(screen.getByRole("textbox", { name: "report" })).toHaveValue(
    "out/nova.json",
  );
});

const BROKEN = {
  ...ADD,
  inputs: [],
  problem: {
    reason: "The header is not valid YAML.",
    files: [ADD.file],
    line: 2,
  },
} satisfies ToolSummary;

it("keeps Stop and what is typed when the header breaks during a run, and runs nothing until it is fixed", async () => {
  const end = runsUntilTold();
  const { reread, user } = open();
  await user.type(await screen.findByRole("textbox", { name: "name" }), "Nova");
  await user.click(await runButton(/^Run/));
  await screen.findByRole("button", { name: "Stop" });

  reread(toolGroups({ platform: [BROKEN] }), toolDetail(BROKEN));

  expect(await screen.findByRole("region", { name: "Problem" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Stop" })).toBeEnabled();
  expect(screen.getByRole("textbox", { name: "name" })).toHaveValue("Nova");
  await end();
});

it("keeps what is typed when the header breaks, with Run disabled until it is fixed", async () => {
  const { reread, user } = open();
  await user.type(await screen.findByRole("textbox", { name: "name" }), "Nova");
  await runButton(/^Run/);

  reread(toolGroups({ platform: [BROKEN] }), toolDetail(BROKEN));
  await waitFor(() => {
    expect(screen.getByRole("button", { name: /^Run/ })).toBeDisabled();
  });
  expect(screen.getByRole("textbox", { name: "name" })).toHaveValue("Nova");

  reread(toolGroups({ platform: [ADD] }), toolDetail(ADD));
  expect(await runButton(/^Run/)).toBeVisible();
  expect(screen.getByRole("textbox", { name: "name" })).toHaveValue("Nova");
});

it("offers no form for a tool that was broken when its page opened", async () => {
  show(BROKEN);
  open();

  expect(await screen.findByRole("region", { name: "Problem" })).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /^Run/ }),
  ).not.toBeInTheDocument();
});

it("keeps Stop when the tool goes away during a run, even behind a personal tool of its name", async () => {
  const end = runsUntilTold();
  const { reread, user } = open();
  await user.type(await screen.findByRole("textbox", { name: "name" }), "Nova");
  await user.click(await runButton(/^Run/));
  await screen.findByRole("button", { name: "Stop" });

  reread(toolGroups({ platform: [] }), null);
  expect(await screen.findByText("This tool does not exist")).toBeVisible();
  expect(screen.getByRole("button", { name: "Stop" })).toBeEnabled();

  reread(
    toolGroups({ platform: [] }, [
      { ...ADD, level: "personal", repoName: null },
    ]),
    null,
  );
  expect(await screen.findByRole("button", { name: "Stop" })).toBeEnabled();
  await end();
});

it("says a tool does not exist once its file is gone and nothing runs", async () => {
  const { reread } = open();
  await runButton(/^Run/);

  reread(toolGroups({ platform: [] }), null);

  expect(await screen.findByText("This tool does not exist")).toBeVisible();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
});

function newWith({ holdsMore = false, loadsOutside = false } = {}) {
  const tool = { ...ADD, trust: "new" } as const;
  show(tool, {
    approval: {
      fingerprint: "one",
      content: holdsMore
        ? "--- add.sh\nrun()\n--- _api.sh\ncurl api"
        : "--- add.sh\necho done",
      holdsMore,
      loadsOutside,
      diff: null,
    },
  });
}

it("shows on the page of a new tool all that is trusted with it, when that is more than its script", async () => {
  newWith({ holdsMore: true });
  open();

  const card = await screen.findByRole("region", { name: "What you trust" });
  expect(card).toHaveTextContent("curl api");
  expect(card).not.toHaveTextContent("--- add.sh");
});

it("leaves the script of a new tool to the right panel, and shows it on the page once the panel is folded", async () => {
  newWith();
  const { unmount } = open();
  await runButton(/^Trust and run/);
  expect(
    screen.queryByRole("region", { name: "What you trust" }),
  ).not.toBeInTheDocument();
  unmount();
  open({ panelShown: false });

  const card = await screen.findByRole("region", { name: "What you trust" });
  expect(card).toHaveTextContent("echo done");
});

it("says when a new tool names a file outside the tools folder", async () => {
  newWith({ loadsOutside: true });
  open();

  const card = await screen.findByRole("region", { name: "What you trust" });
  expect(card).toHaveTextContent("echo done");
  expect(card).toHaveTextContent(
    "It loads files outside .verdikt/tools, which this does not cover.",
  );
});

it("leaves empty the field of an earlier run that held a secret, and says why", async () => {
  host.calls.mockResolvedValue({
    calls: [
      {
        ...CALL,
        given: {
          values: { name: ["•••• MY_KEY"], report: ["out/nova.json"] },
          arguments: [],
          masked: { values: ["name"], arguments: false },
        },
      },
    ],
  });
  const { user } = open();
  const runs = await screen.findByRole("list", { name: "Last runs" });
  await user.click(within(runs).getByRole("button", { name: /You/ }));

  const field = screen.getByRole("textbox", { name: "name" });
  expect(field).toHaveValue("");
  expect(field).toHaveAccessibleDescription(/^Left empty: it held a secret/);
  expect(screen.getByRole("textbox", { name: "report" })).toHaveValue(
    "out/nova.json",
  );
  await user.click(await runButton(/^Run/));
  expect(await screen.findByText("The tool needs name.")).toBeVisible();
  expect(host.run).not.toHaveBeenCalled();
  await user.type(field, "Acme");
  expect(field).not.toHaveAccessibleDescription(/^Left empty/);
});

it("shows nothing to trust again for a trusted tool, whatever the right panel", async () => {
  open({ panelShown: false });
  await runButton(/^Run/);

  expect(
    screen.queryByRole("region", { name: "What you trust" }),
  ).not.toBeInTheDocument();
});
