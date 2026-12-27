import type {
  DismissFoundLabelInput,
  HiddenLabel,
  HideLabelInput,
  LabelledTasks,
  RenamedLabel,
  RenameLabelInput,
  SetLabelsInput,
  UsedLabels,
} from "@repo/sdk";
import type { ShortcutFired } from "@repo/sdk/electron-bridge";
import { QueryClient } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { renderAt } from "~/__tests__/render-at";
import { resetStores } from "~/__tests__/resettable-stores";
import { TitleDetails } from "~/components/app-shell/title-details";
import { LabelDialogContainer } from "~/features/labels/label-dialog.container";

type Label = LabelledTasks["tasks"][number]["labels"][number];

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const OTHER_TASK_ID = "0190a4c0-0000-7000-8000-000000000002";

const host = vi.hoisted(() => ({
  own: true,
  tasks: { tasks: [] } as LabelledTasks,
  read: vi.fn<() => Promise<LabelledTasks>>(),
  typingReady: vi.fn<() => void>(),
  reads: 0,
  used: { labels: [], renamed: [] } as UsedLabels,
  set: vi.fn<(input: SetLabelsInput) => Promise<null>>(),
  rename: vi.fn<(input: RenameLabelInput) => Promise<RenamedLabel>>(),
  hide: vi.fn<(input: HideLabelInput) => Promise<HiddenLabel>>(),
  dismissFound: vi.fn<(input: DismissFoundLabelInput) => Promise<null>>(),
  refused: vi.fn<(error: unknown) => void>(),
  said: vi.fn<(code: string) => void>(),
  shortcuts: new Set<(fired: ShortcutFired) => void>(),
}));

vi.mock("zustand", () => import("~/__tests__/resettable-stores"));

vi.mock("~/lib/notify", () => ({
  notifySaveRefused: host.refused,
  notifyWithAction: host.said,
  notifyFailure: (_error: unknown, code: string) => host.said(code),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost(
    {
      server: { get: () => Promise.resolve({ connections: [], shown: null }) },
      task: {
        list: () =>
          Promise.resolve({
            flowConversations: [],
            tasks: host.own
              ? [
                  {
                    id: TASK_ID,
                    title: "Fix the login",
                    orgId: null,
                    pinned: false,
                    pickedUp: null,
                    sessions: [],
                    repoName: "platform",
                    branch: null,
                    worktree: {
                      kind: "worktree",
                      status: "creating",
                      path: null,
                      failure: null,
                    },
                    state: "on",
                  },
                ]
              : [],
          }) as never,
      },
      label: {
        tasks: () => {
          host.reads += 1;
          return host.read();
        },
        used: () => Promise.resolve(host.used),
        set: (input) => host.set(input),
        rename: (input) => host.rename(input),
        hide: (input) => host.hide(input),
        dismissFound: (input) => host.dismissFound(input),
      },
    },
    {
      typingReady: host.typingReady,
      onShortcut: (listener: (fired: ShortcutFired) => void) => {
        host.shortcuts.add(listener);
        return () => {
          host.shortcuts.delete(listener);
        };
      },
    },
  );
});

function written(key: string, value: string | null = null): Label {
  return { key, value, origin: "hand", by: null };
}

function labelled(
  labels: Label[],
  { editable = true, nameable = false } = {},
): LabelledTasks {
  return {
    tasks: [{ taskId: TASK_ID, editable, nameable, labels, found: [] }],
  };
}

function used(...labels: [string, string | null][]): UsedLabels {
  return {
    labels: labels.map(([key, value]) => ({ label: { key, value }, tasks: 3 })),
    renamed: [],
  };
}

function open(): ReturnType<typeof renderAt> {
  return renderAt({
    path: "/tasks/$taskId",
    at: `/tasks/${TASK_ID}`,
    queryClient: new QueryClient({
      defaultOptions: { queries: { retry: false } },
    }),
    screen: (
      <>
        <TitleDetails taskId={TASK_ID} />
        <LabelDialogContainer appOpen />
      </>
    ),
  });
}

function pressShortcut(): void {
  act(() => {
    for (const listener of host.shortcuts) {
      listener({ id: "label-task", index: 0 });
    }
  });
}

async function openPicker(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole("button", { name: "Add a label" }));
  return screen.findByRole("combobox", { name: "Labels of the task" });
}

function chips(): (string | null)[] {
  return within(screen.getByRole("group", { name: "Labels", hidden: true }))
    .getAllByText("Label")
    .map(({ parentElement }) => parentElement?.textContent ?? null);
}

async function openMenuOf(name: RegExp): Promise<HTMLElement> {
  fireEvent.keyDown(await screen.findByRole("button", { name }), {
    key: "Enter",
  });
  return screen.findByRole("menu");
}

beforeEach(() => {
  resetStores();
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  Element.prototype.scrollIntoView = () => undefined;
  host.own = true;
  host.tasks = labelled([]);
  host.used = used();
  host.reads = 0;
  host.read.mockReset().mockImplementation(() => Promise.resolve(host.tasks));
  host.typingReady.mockReset();
  host.set.mockReset().mockReturnValue(new Promise(() => undefined));
  host.refused.mockReset();
  host.said.mockReset();
  host.rename.mockReset();
  host.hide.mockReset();
  host.dismissFound.mockReset().mockReturnValue(new Promise(() => undefined));
});

it("creates budget q1 from budget: q1 and Enter, and shows its chip before the host answers", async () => {
  open();
  const field = await openPicker();

  fireEvent.change(field, { target: { value: "budget: q1" } });
  fireEvent.keyDown(field, { key: "Enter" });

  await waitFor(() => {
    expect(chips()).toEqual(["Label budgetq1"]);
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(host.set).toHaveBeenCalledWith({
    taskId: TASK_ID,
    set: [{ key: "budget", value: "q1" }],
    remove: [],
  });
});

it("takes a refused label back and says so", async () => {
  const refused = new Error("refused");
  host.set.mockRejectedValue(refused);
  open();
  const field = await openPicker();

  fireEvent.change(field, { target: { value: "urgent" } });
  fireEvent.keyDown(field, { key: "Enter" });

  await waitFor(() => {
    expect(host.refused).toHaveBeenCalledOnce();
  });
  expect(screen.getByRole("button", { name: "Add a label" })).toHaveTextContent(
    "Add a label",
  );
});

it("keeps the picker open with Shift, and never puts Enter on the label just added", async () => {
  host.used = used(["urgent", null], ["internal", null]);
  open();
  const field = await openPicker();
  await screen.findByRole("option", { name: /urgent/u });

  fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
  await screen.findByRole("option", { name: /urgent/u, checked: true });
  fireEvent.keyDown(field, { key: "Enter", shiftKey: true });

  await waitFor(() => {
    expect(chips()).toEqual(["Label internal", "Label urgent"]);
  });
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("changes a value from its chip, among the values already used", async () => {
  host.tasks = labelled([written("client", "acme")]);
  host.used = used(["client", "acme"], ["client", "nova"], ["project", "web"]);
  open();
  const menu = await openMenuOf(/client.*acme/u);

  expect(
    within(menu)
      .getAllByRole("menuitemradio")
      .map(({ textContent }) => textContent),
  ).toEqual(["acme", "nova"]);
  fireEvent.click(within(menu).getByRole("menuitemradio", { name: "nova" }));

  await waitFor(() => {
    expect(chips()).toEqual(["Label clientnova"]);
  });
});

it("asks another value of the same key", async () => {
  host.tasks = labelled([written("client", "acme")]);
  open();
  const menu = await openMenuOf(/client.*acme/u);

  fireEvent.click(
    within(menu).getByRole("menuitem", { name: "Another value…" }),
  );

  expect(
    await screen.findByRole("combobox", { name: "Labels of the task" }),
  ).toHaveValue("client=");
});

it("removes a label and moves the focus to the one that takes its place", async () => {
  host.tasks = labelled([written("internal"), written("urgent")]);
  open();
  const menu = await openMenuOf(/internal/u);

  fireEvent.click(
    within(menu).getByRole("menuitem", { name: "Remove from this task" }),
  );

  await waitFor(() => {
    expect(chips()).toEqual(["Label urgent"]);
  });
  expect(host.set).toHaveBeenCalledWith({
    taskId: TASK_ID,
    set: [],
    remove: ["internal"],
  });
  expect(screen.getByRole("button", { name: /urgent/u })).toHaveFocus();
});

it("opens and closes the picker with its shortcut", async () => {
  open();
  await screen.findByRole("button", { name: "Add a label" });

  pressShortcut();
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
  pressShortcut();
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

it("shows the labels of a colleague's task read only, with who set them", async () => {
  host.own = false;
  host.tasks = labelled([{ ...written("client", "acme"), by: "Sam" }], {
    editable: false,
  });
  open();

  expect(await screen.findByTitle("client=acme, set by Sam")).toHaveTextContent(
    "Label clientacme",
  );
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  host.typingReady.mockClear();
  pressShortcut();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(host.typingReady).toHaveBeenCalledOnce();
});

it("folds what passes ten labels and shows them all on demand", async () => {
  host.tasks = labelled(
    Array.from({ length: 40 }, (_, index) =>
      written(`key-${String(index).padStart(2, "0")}`),
    ),
  );
  open();

  const more = await screen.findByRole("button", { name: "+30 more" });
  expect(chips()).toHaveLength(10);
  fireEvent.click(more);
  expect(chips()).toHaveLength(40);
});

it("reads the labels again once for a task the list does not hold yet", async () => {
  host.tasks = { tasks: [] };
  open();

  await waitFor(() => {
    expect(host.reads).toBe(2);
  });
  expect(
    await screen.findByRole("button", { name: "Add a label" }),
  ).toBeInTheDocument();
  expect(host.reads).toBe(2);
});

it("never puts Enter on a label the task already has", async () => {
  host.tasks = labelled([written("client", "acme"), written("urgent")]);
  open();
  const field = await openPicker();

  for (const typed of ["client=AC", "client=ACME", "urgen", "urgent"]) {
    fireEvent.change(field, { target: { value: typed } });
  }
  fireEvent.keyDown(field, { key: "Enter" });
  fireEvent.change(field, { target: { value: "client=AC" } });
  fireEvent.change(field, { target: { value: "client=ACME" } });
  fireEvent.keyDown(field, { key: "Enter" });

  expect(host.set).not.toHaveBeenCalled();
  expect(
    screen.queryByRole("option", { selected: true }),
  ).not.toBeInTheDocument();

  fireEvent.keyDown(field, { key: "ArrowDown" });
  fireEvent.keyDown(field, { key: "Enter" });
  await waitFor(() => {
    expect(host.set).toHaveBeenCalledWith({
      taskId: TASK_ID,
      set: [],
      remove: ["client"],
    });
  });
});

it("puts Enter on nothing once Shift+Enter leaves only labels the task has", async () => {
  host.tasks = labelled([written("internal")]);
  open();
  const field = await openPicker();

  fireEvent.change(field, { target: { value: "urgent" } });
  fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
  await screen.findByRole("option", { name: /urgent/u, checked: true });
  expect(
    screen.queryByRole("option", { selected: true }),
  ).not.toBeInTheDocument();
  fireEvent.keyDown(field, { key: "Enter" });

  expect(screen.getAllByRole("option", { checked: true })).toHaveLength(2);
});

it("takes the held keys once its field has the focus, and once it closes", async () => {
  open();
  await screen.findByRole("button", { name: "Add a label" });
  expect(host.typingReady).not.toHaveBeenCalled();

  pressShortcut();
  expect(await screen.findByRole("combobox")).toHaveFocus();
  expect(host.typingReady).toHaveBeenCalledOnce();
  pressShortcut();
  await waitFor(() => {
    expect(host.typingReady).toHaveBeenCalledTimes(2);
  });
});

it("opens the picker once the labels are there when its shortcut came first", async () => {
  const reading = Promise.withResolvers<LabelledTasks>();
  host.read.mockReturnValue(reading.promise);
  open();
  await waitFor(() => {
    expect(host.reads).toBe(1);
  });

  pressShortcut();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(host.typingReady).not.toHaveBeenCalled();
  reading.resolve(host.tasks);

  expect(await screen.findByRole("dialog")).toBeInTheDocument();
});

it("lets the held keys go when the labels it waited for are read only", async () => {
  const reading = Promise.withResolvers<LabelledTasks>();
  host.own = false;
  host.read.mockReturnValue(reading.promise);
  open();
  await waitFor(() => {
    expect(host.reads).toBe(1);
  });

  pressShortcut();
  reading.resolve(labelled([written("urgent")], { editable: false }));

  await waitFor(() => {
    expect(host.typingReady).toHaveBeenCalledOnce();
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("closes the picker when the page shows another task", async () => {
  const { go } = open();
  await openPicker();

  await go(`/tasks/${OTHER_TASK_ID}`);

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await go(`/tasks/${TASK_ID}`);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("drops the ask when the app closes under the picker", async () => {
  const { go } = open();
  await openPicker();

  await go("/join");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await go(`/tasks/${TASK_ID}`);

  expect(
    await screen.findByRole("button", { name: "Add a label" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("lets the held keys go at once while the app is not open", async () => {
  renderAt({
    path: "/join",
    queryClient: new QueryClient(),
    screen: (
      <>
        <h1>Join</h1>
        <LabelDialogContainer appOpen={false} />
      </>
    ),
  });
  await screen.findByRole("heading", { name: "Join" });

  pressShortcut();

  expect(host.typingReady).toHaveBeenCalledOnce();
});

it("says that the labels could not be loaded", async () => {
  host.read.mockRejectedValue(new Error("unreadable"));
  open();

  expect(
    await screen.findByText("Labels could not be loaded."),
  ).toBeInTheDocument();
  pressShortcut();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(host.typingReady).toHaveBeenCalledOnce();
});

it("offers no rename to someone who does not name labels for everyone", async () => {
  host.tasks = labelled([written("client", "acme")]);
  open();

  const menu = await openMenuOf(/client.*acme/u);

  expect(
    within(menu)
      .getAllByRole("menuitem")
      .map(({ textContent }) => textContent),
  ).toEqual(["Another value…", "Remove from this task"]);
});

it("renames a word for everyone and gives the focus to its new chip", async () => {
  host.tasks = labelled([written("internal"), written("urgent")], {
    nameable: true,
  });
  host.used = used(["urgent", null]);
  host.rename.mockImplementation(() => {
    host.tasks = labelled([written("hot"), written("internal")], {
      nameable: true,
    });
    return Promise.resolve({
      tasks: 3,
      to: { key: "hot", value: null },
      merged: false,
      undo: [],
    });
  });
  open();
  const menu = await openMenuOf(/urgent/u);
  fireEvent.click(within(menu).getByRole("menuitem", { name: /^Rename/u }));

  const field = await screen.findByRole("textbox", { name: "Label" });
  fireEvent.change(field, { target: { value: "hot" } });
  fireEvent.click(screen.getByRole("button", { name: "Rename" }));

  await waitFor(() => {
    expect(chips()).toEqual(["Label hot", "Label internal"]);
  });
  await waitFor(() => {
    expect(screen.getByRole("button", { name: /hot/u })).toHaveFocus();
  });
  expect(host.rename).toHaveBeenCalledWith({
    orgId: null,
    from: { key: "urgent", value: null },
    to: { key: "hot", value: null },
  });
});

it("gives the focus to the chip an old word leads to", async () => {
  host.tasks = labelled([written("internal"), written("urgent")], {
    nameable: true,
  });
  host.used = {
    labels: [],
    renamed: [
      { label: { key: "asap", value: null }, now: { key: "hot", value: null } },
    ],
  };
  host.rename.mockImplementation(() => {
    host.tasks = labelled([written("hot"), written("internal")], {
      nameable: true,
    });
    return Promise.resolve({
      tasks: 1,
      to: { key: "hot", value: null },
      merged: false,
      undo: [],
    });
  });
  open();
  const menu = await openMenuOf(/urgent/u);
  fireEvent.click(within(menu).getByRole("menuitem", { name: /^Rename/u }));
  fireEvent.change(await screen.findByRole("textbox", { name: "Label" }), {
    target: { value: "asap" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Rename" }));

  await waitFor(() => {
    expect(screen.getByRole("button", { name: /hot/u })).toHaveFocus();
  });
});

it("removes a label everywhere before the host answers, and moves the focus on", async () => {
  host.tasks = labelled([written("internal"), written("urgent")], {
    nameable: true,
  });
  host.hide.mockReturnValue(new Promise(() => undefined));
  open();
  const menu = await openMenuOf(/internal/u);
  fireEvent.click(
    within(menu).getByRole("menuitem", { name: "Remove everywhere…" }),
  );
  fireEvent.click(
    await screen.findByRole("button", { name: /^Remove everywhere/u }),
  );

  await waitFor(() => {
    expect(chips()).toEqual(["Label urgent"]);
  });
  await waitFor(() => {
    expect(screen.getByRole("button", { name: /urgent/u })).toHaveFocus();
  });
});

it("puts a label back when it could not be removed everywhere", async () => {
  host.tasks = labelled([written("internal")], { nameable: true });
  host.hide.mockRejectedValue(new Error("refused"));
  open();
  const menu = await openMenuOf(/internal/u);
  fireEvent.click(
    within(menu).getByRole("menuitem", { name: "Remove everywhere…" }),
  );
  fireEvent.click(
    await screen.findByRole("button", { name: /^Remove everywhere/u }),
  );

  await waitFor(() => {
    expect(host.said).toHaveBeenCalledWith("LABEL.NOT_HIDDEN");
  });
  expect(chips()).toEqual(["Label internal"]);
});

describe("what a step found for a key that has another value", () => {
  beforeEach(() => {
    host.tasks = {
      tasks: labelled([written("client", "acme")]).tasks.map((task) => ({
        ...task,
        found: [{ key: "client", value: "nova", by: "identify" }],
      })),
    };
  });

  it("is taken with Change, at once", async () => {
    open();
    expect(await screen.findByText("identify found")).toBeVisible();
    expect(chips()).toEqual(["Label clientacme"]);

    fireEvent.click(screen.getByRole("button", { name: "Change" }));

    await waitFor(() => {
      expect(chips()).toEqual(["Label clientnova"]);
    });
    expect(screen.queryByText("identify found")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /client/u })).toHaveFocus();
    expect(host.set).toHaveBeenCalledWith({
      taskId: TASK_ID,
      set: [{ key: "client", value: "nova" }],
      remove: [],
    });
  });

  it("goes away with the cross, and the label stays", async () => {
    open();

    fireEvent.click(
      await screen.findByRole("button", { name: "Keep the current label" }),
    );

    await waitFor(() => {
      expect(screen.queryByText("identify found")).not.toBeInTheDocument();
    });
    expect(chips()).toEqual(["Label clientacme"]);
    expect(screen.getByRole("button", { name: /client/u })).toHaveFocus();
    expect(host.dismissFound).toHaveBeenCalledWith({
      taskId: TASK_ID,
      key: "client",
    });
  });
});
