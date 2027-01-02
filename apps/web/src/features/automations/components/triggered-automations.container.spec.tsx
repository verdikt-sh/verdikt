import type {
  AnswerBurstInput,
  Automation,
  AutomationDetail,
  BurstAnswered,
  FoundAutomation,
  Occurrence,
  OccurrencePage,
  TriggerEvent,
  TriggerReading,
  TriggerStop,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  automation,
  occurrence,
  triggeredAutomation,
  triggerEvent,
} from "~/__tests__/automations";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { toolDetail, toolSummary } from "~/__tests__/tools";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { AutomationHistoryContainer } from "~/features/automations/automation-history.container";
import { AutomationsListContainer } from "~/features/automations/automations-list.container";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<{ automations: Automation[] }>>(),
  get: vi.fn<() => Promise<FoundAutomation>>(),
  look: vi.fn<(input: { id: string }) => Promise<FoundAutomation>>(),
  resume: vi.fn<(input: { id: string }) => Promise<FoundAutomation>>(),
  answer: vi.fn<(input: AnswerBurstInput) => Promise<BurstAnswered>>(),
  skip: vi.fn<(input: { id: string }) => Promise<{ occurrence: null }>>(),
  occurrences: vi.fn<() => Promise<OccurrencePage>>(),
  notice: vi.fn<(code: string, values?: object) => void>(),
}));

vi.mock("~/lib/notify", async (original) => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    ...(await original<object>()),
    notify: host.notice,
    notifyFailure: failureNoticeOn(host.notice),
  };
});

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    automation: {
      list: () => host.list(),
      get: () => host.get(),
      look: (input) => host.look(input),
      resume: (input) => host.resume(input),
      answerBurst: (input) => host.answer(input),
      skip: (input) => host.skip(input),
      occurrences: () => host.occurrences(),
    },
    server: { get: () => Promise.resolve({ connections: [], shown: null }) },
    flow: { get: () => Promise.resolve(null) },
    tool: {
      get: () =>
        Promise.resolve(
          toolDetail(
            toolSummary({
              name: "tickets/ready",
              level: "personal",
              trust: "changed",
            }),
          ),
        ),
    },
  });
});

const NOW = new Date(2026, 11, 26, 9, 12);

const ID = automation().id;

const PAGE = `/automations/${ID}`;

const SINCE = new Date(2026, 11, 26, 9, 5).toISOString();

const MINUTE = 60_000;

function detailOf(
  shown: Automation,
  {
    askedEvents = [],
    queued = [],
  }: Partial<Pick<AutomationDetail, "askedEvents" | "queued">> = {},
): AutomationDetail {
  return {
    automation: shown,
    launchText: null,
    agent: null,
    inputs: {},
    secretInputs: [],
    needsEvent: true,
    askedEvents,
    queued,
  };
}

function hostHas(shown: Automation, askedEvents: TriggerEvent[] = []): void {
  host.list.mockResolvedValue({ automations: [shown] });
  host.get.mockResolvedValue({
    automation: detailOf(shown, { askedEvents }),
  });
}

function hostQueued(...queued: Occurrence[]): void {
  const shown = triggeredAutomation({ queued: queued.length });
  host.list.mockResolvedValue({ automations: [shown] });
  host.get.mockResolvedValue({ automation: detailOf(shown, { queued }) });
}

function stopped(
  reason: TriggerStop["reason"],
  {
    problem = null,
    ...more
  }: Partial<TriggerReading> & { problem?: string | null } = {},
): Automation {
  return triggeredAutomation({
    nextLookAt: null,
    stop: { reason, since: SINCE, problem },
    ...more,
  });
}

function idOf(number: number): string {
  return `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
}

function events(count: number): TriggerEvent[] {
  return Array.from({ length: count }, (_, index) =>
    triggerEvent({ id: idOf(index + 1), title: `Ticket ${index + 1}` }),
  );
}

function eventRun(
  number: number,
  { title, ...changes }: Partial<Occurrence> & { title: string },
): Occurrence {
  return occurrence({
    id: idOf(number),
    trigger: "event",
    namedAt: new Date(2026, 11, 26, 9, 0).toISOString(),
    event: triggerEvent({
      id: idOf(number + 500),
      title,
      at: new Date(2026, 11, 26, 8, number).toISOString(),
    }),
    ...changes,
  });
}

function hostRan(...occurrences: Occurrence[]): void {
  host.occurrences.mockResolvedValue({
    occurrences,
    total: occurrences.length,
    next: null,
  });
}

function openAt(path: string) {
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <HeaderSlotProvider>
          <HeaderSlot name="title" />
          <HeaderSlot name="actions" />
          <Outlet />
        </HeaderSlotProvider>
      </TooltipProvider>
    ),
  });
  const appRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    component: Outlet,
  });
  const page = <Path extends string>(
    to: Path,
    component: () => React.ReactNode,
  ) => createRoute({ getParentRoute: () => appRoute, path: to, component });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      appRoute.addChildren([
        page("/automations/", AutomationsListContainer),
        page("/automations/$automationId", AutomationHistoryContainer),
      ]),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

function trigger(): Promise<HTMLElement> {
  return screen.findByRole("group", { name: "What starts it" });
}

async function findBanner(): Promise<HTMLElement> {
  await screen.findByRole("heading", { name: "Runs" });
  return screen.getByRole("status");
}

function showPage(state: DocumentVisibilityState): void {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  act(() => {
    window.dispatchEvent(new Event("visibilitychange"));
  });
}

async function openChoice(): Promise<HTMLElement> {
  openAt(PAGE);
  const banner = await findBanner();
  expect(banner).toHaveTextContent(
    "tickets/ready found 183 new events at once. None was started",
  );
  await userEvent.click(
    within(banner).getByRole("button", { name: "Choose…" }),
  );
  return screen.findByRole("dialog", { name: "183 new events at once" });
}

function answered(outcome: BurstAnswered["outcome"], queued: number): void {
  const after = triggeredAutomation({ queued });
  host.answer.mockImplementation(() => {
    hostHas(after);
    return Promise.resolve({ outcome, queued, automation: detailOf(after) });
  });
}

beforeEach(() => {
  vi.setSystemTime(NOW);
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      public observe = vi.fn();
      public disconnect = vi.fn();
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(800);
  for (const mock of Object.values(host)) mock.mockReset();
  hostHas(triggeredAutomation());
  hostRan();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the list", () => {
  it("names the tool that starts an automation, how often it looks and what is queued", async () => {
    hostHas(triggeredAutomation({ queued: 3 }));
    openAt("/automations");

    const row = await screen.findByRole("listitem");
    expect(row).toHaveTextContent("tickets/ready");
    expect(row).toHaveTextContent("Looks every minute");
    expect(row).toHaveTextContent("3 queued");
  });

  it("says a stopped one is stopped, why, and what waits, and lets the user turn it off", async () => {
    hostHas(stopped("key-refused", { queued: 2 }));
    openAt("/automations");

    const row = await screen.findByRole("listitem");
    expect(row).toHaveTextContent("Stopped: key refused");
    expect(row).toHaveTextContent("2 queued");
    expect(row).not.toHaveTextContent("Looks every minute");
    expect(within(row).getByRole("switch")).toBeChecked();
    expect(within(row).getByRole("switch")).toHaveAccessibleDescription(
      "Stopped: key refused",
    );
  });

  it("says when it looks again while its looks fail", async () => {
    hostHas(
      triggeredAutomation({
        failure: { reason: "broken", since: SINCE, problem: null },
        nextLookAt: new Date(2026, 11, 26, 9, 20).toISOString(),
      }),
    );
    openAt("/automations");

    const row = await screen.findByRole("listitem");
    expect(row).toHaveTextContent("Not working");
    expect(row).toHaveTextContent("Next look 09:20");
    expect(row).not.toHaveTextContent("Stopped");
  });

  it.each([
    ["offline", "Offline"],
    ["down", "Service down"],
  ] as const)(
    "says briefly why its looks fail when %s",
    async (reason, words) => {
      hostHas(
        triggeredAutomation({
          failure: { reason, since: SINCE, problem: null },
          nextLookAt: new Date(2026, 11, 26, 9, 20).toISOString(),
          queued: 2,
        }),
      );
      openAt("/automations");

      const row = await screen.findByRole("listitem");
      expect(row).toHaveTextContent(words);
      expect(row).toHaveTextContent("Next look 09:20 · 2 queued");
    },
  );

  it("never shows as a schedule what a later version wrote", async () => {
    hostHas(
      automation({
        starts: { kind: "schedule", cron: "0 0 30 2 *" },
        nextRunAt: null,
      }),
    );
    openAt("/automations");

    const row = await screen.findByRole("listitem");
    expect(row).toHaveTextContent("Needs a newer Verdikt");
    expect(row).not.toHaveTextContent("30 2");
  });
});

describe("what the page says of the trigger", () => {
  it("says whose changes count, the last look, the next one and the queue", async () => {
    hostHas(triggeredAutomation({ queued: 3 }));
    openAt(PAGE);

    const status = await trigger();
    expect(status).toHaveTextContent("When tickets/ready finds something");
    expect(status).toHaveTextContent("from you only");
    expect(status).toHaveTextContent("Looks every minute");
    expect(status).toHaveTextContent("Last look 09:11");
    expect(status).toHaveTextContent("Next look 09:13");
    expect(status).toHaveTextContent("3 queued");
  });

  it("looks now, says it is looking, and shows the new look", async () => {
    const answer = Promise.withResolvers<FoundAutomation>();
    host.look.mockReturnValue(answer.promise);
    openAt(PAGE);
    const status = await trigger();

    await userEvent.click(
      within(status).getByRole("button", { name: "Look now" }),
    );

    const looking = within(status).getByRole("button", { name: "Looking…" });
    expect(looking).toHaveAttribute("aria-busy", "true");
    await userEvent.click(looking);
    expect(host.look).toHaveBeenCalledExactlyOnceWith({ id: ID });
    const looked = triggeredAutomation({
      lookedAt: new Date(2026, 11, 26, 9, 12).toISOString(),
    });
    hostHas(looked);
    answer.resolve({ automation: detailOf(looked) });

    expect(
      await within(status).findByRole("button", { name: "Look now" }),
    ).toBeVisible();
    expect(status).toHaveTextContent("Last look 09:12");
  });

  it("says a look could not be asked for", async () => {
    host.look.mockRejectedValue(new Error("no"));
    openAt(PAGE);

    await userEvent.click(
      await screen.findByRole("button", { name: "Look now" }),
    );

    await waitFor(() => {
      expect(host.notice).toHaveBeenCalledWith("TRIGGER.NOT_LOOKED", {
        tool: "tickets/ready",
      });
    });
  });

  it.each([
    ["offline", "Offline, next look 09:20"],
    ["down", "Service down, next look 09:20"],
  ] as const)(
    "says next to the next look that it is %s, without a banner",
    async (reason, words) => {
      hostHas(
        triggeredAutomation({
          failure: { reason, since: SINCE, problem: null },
          nextLookAt: new Date(2026, 11, 26, 9, 20).toISOString(),
        }),
      );
      openAt(PAGE);

      expect(await trigger()).toHaveTextContent(words);
      await screen.findByRole("heading", { name: "Runs" });
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    },
  );

  it("claims no look when the script could not run", async () => {
    for (const reading of [
      stopped("secret-missing"),
      stopped("tool-changed"),
      triggeredAutomation({
        failure: { reason: "offline", since: SINCE, problem: null },
      }),
    ]) {
      hostHas(reading);
      const { unmount } = openAt(PAGE);
      expect(await trigger()).not.toHaveTextContent("Last look");
      unmount();
    }
    hostHas(stopped("key-refused"));
    openAt(PAGE);
    expect(await trigger()).toHaveTextContent("Last look 09:11");
  });

  it("offers no look while it is off", async () => {
    hostHas(triggeredAutomation({ nextLookAt: null }, { enabled: false }));
    openAt(PAGE);

    expect(await trigger()).toHaveTextContent("Off");
    expect(
      screen.queryByRole("button", { name: "Look now" }),
    ).not.toBeInTheDocument();
  });

  it("says in a calm line that the tool does not work, with its problem", async () => {
    hostHas(
      triggeredAutomation({
        failure: {
          reason: "broken",
          since: SINCE,
          problem: "It printed no JSON.",
        },
      }),
    );
    openAt(PAGE);

    expect(
      await screen.findByText(
        "tickets/ready has not worked since 09:05: It printed no JSON.",
      ),
    ).toBeVisible();
    await screen.findByRole("heading", { name: "Runs" });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("says it does not know what a later version wrote", async () => {
    hostHas(
      automation({
        starts: { kind: "schedule", cron: "0 0 30 2 *" },
        nextRunAt: null,
      }),
    );
    openAt(PAGE);

    expect(
      await screen.findByText(
        "Started by something this version of Verdikt does not know",
      ),
    ).toBeVisible();
    expect(screen.queryByText(/30 2/u)).not.toBeInTheDocument();
  });
});

describe("the last look on screen", () => {
  it("is read again each minute, and never while the page is hidden", async () => {
    vi.useFakeTimers({ now: NOW, shouldAdvanceTime: true });
    openAt(PAGE);
    await trigger();
    const read = host.get.mock.calls.length;
    hostHas(
      triggeredAutomation({
        lookedAt: new Date(2026, 11, 26, 9, 12).toISOString(),
      }),
    );

    await act(() => vi.advanceTimersByTimeAsync(MINUTE));
    expect(host.get).toHaveBeenCalledTimes(read + 1);
    expect(await trigger()).toHaveTextContent("Last look 09:12");

    showPage("hidden");
    await act(() => vi.advanceTimersByTimeAsync(5 * MINUTE));
    expect(host.get).toHaveBeenCalledTimes(read + 1);
    showPage("visible");
  });

  it("is not read again for a schedule, nor once it stopped", async () => {
    vi.useFakeTimers({ now: NOW, shouldAdvanceTime: true });
    hostHas(stopped("key-refused"));
    openAt(PAGE);
    await trigger();
    const read = host.get.mock.calls.length;

    await act(() => vi.advanceTimersByTimeAsync(3 * MINUTE));

    expect(host.get).toHaveBeenCalledTimes(read);
  });
});

describe("a stopped trigger", () => {
  it.each<[TriggerStop["reason"], string, string | null, string, string]>([
    [
      "key-refused",
      "The key of tickets/ready was refused.",
      null,
      "Open Secrets",
      "/settings/secrets",
    ],
    [
      "secret-missing",
      "TICKETS_KEY is missing.",
      "TICKETS_KEY is missing.",
      "Open Secrets",
      "/settings/secrets",
    ],
    [
      "secret-missing",
      "tickets/ready lacks a secret.",
      null,
      "Open Secrets",
      "/settings/secrets",
    ],
    [
      "tool-missing",
      "tickets/ready is no longer a tool that starts automations.",
      null,
      "Choose another tool",
      `${PAGE}/edit`,
    ],
  ])(
    "on %s says what happened and leads to where it is settled",
    async (reason, words, problem, action, href) => {
      hostHas(stopped(reason, { problem }));
      openAt(PAGE);

      const banner = await findBanner();
      expect(banner).toHaveTextContent(words);
      expect(
        within(banner).getByRole("link", { name: action }),
      ).toHaveAttribute("href", href);
      expect(
        within(banner).getByRole("button", { name: "Resume" }),
      ).toBeVisible();
      expect(await trigger()).toHaveTextContent("Stopped");
      expect(
        screen.queryByRole("button", { name: "Look now" }),
      ).not.toBeInTheDocument();
    },
  );

  it("resumes, with the button busy until the host answers", async () => {
    const answer = Promise.withResolvers<FoundAutomation>();
    host.resume.mockReturnValue(answer.promise);
    hostHas(stopped("too-many-runs", { queued: 4 }));
    openAt(PAGE);
    const banner = await findBanner();
    expect(banner).toHaveTextContent("20 runs started in one hour.");

    await userEvent.click(
      within(banner).getByRole("button", { name: "Resume" }),
    );

    expect(within(banner).getByRole("button")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(host.resume).toHaveBeenCalledWith({ id: ID });
    const resumed = triggeredAutomation({ queued: 4 });
    hostHas(resumed);
    answer.resolve({ automation: detailOf(resumed) });
    await waitFor(() => {
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    });
  });

  it("still says it stopped when the look that follows Resume finds it so, before the answer comes", async () => {
    hostHas(stopped("secret-missing"));
    host.resume.mockResolvedValue({
      automation: detailOf(triggeredAutomation({ nextLookAt: null })),
    });
    openAt(PAGE);
    const banner = await findBanner();

    await userEvent.click(
      within(banner).getByRole("button", { name: "Resume" }),
    );

    await waitFor(() => {
      expect(
        within(screen.getByRole("status")).getByRole("button", {
          name: "Resume",
        }),
      ).toBeEnabled();
    });
    expect(await trigger()).toHaveTextContent("Stopped");
  });

  it("says it could not resume, and stays", async () => {
    host.resume.mockRejectedValue(new Error("no"));
    hostHas(stopped("too-many-runs"));
    openAt(PAGE);

    await userEvent.click(
      await screen.findByRole("button", { name: "Resume" }),
    );

    await waitFor(() => {
      expect(host.notice).toHaveBeenCalledWith("STOP.NOT_RESUMED", {
        name: "Fix ready tickets",
      });
    });
    expect(screen.getByRole("status")).toBeVisible();
  });

  it.each([
    ["tool-changed", "tickets/ready changed since you trusted it."],
    ["tool-untrusted", "You have not trusted tickets/ready yet."],
  ] as const)(
    "on %s shows the script to trust, and nothing to resume",
    async (reason, words) => {
      hostHas(stopped(reason));
      openAt(PAGE);
      const banner = await findBanner();
      expect(banner).toHaveTextContent(words);
      expect(within(banner).getAllByRole("button")).toHaveLength(1);

      await userEvent.click(
        within(banner).getByRole("button", { name: "Review" }),
      );

      expect(await screen.findByRole("dialog")).toBeVisible();
      expect(
        await screen.findByRole("button", { name: /^Trust/u }),
      ).toBeVisible();
    },
  );
});

describe("a burst", () => {
  const BURST = stopped("burst", { asked: 183 });

  beforeEach(() => {
    hostHas(BURST, events(100));
  });

  it("shows each event with who and when, how many more there are, and how they start", async () => {
    const dialog = await openChoice();

    expect(within(dialog).getAllByRole("checkbox")).toHaveLength(100);
    const first = within(dialog).getByRole("checkbox", { name: /^Ticket 1 / });
    expect(first).toHaveAccessibleName("Ticket 1 Ada Today 08:42");
    expect(dialog).toHaveTextContent("and 83 more");
    expect(dialog).toHaveTextContent("one at a time, 20 an hour at most");
    expect(dialog).toHaveTextContent("never come back");
  });

  it("starts the chosen ones", async () => {
    answered("answered", 2);
    const dialog = await openChoice();
    const start = within(dialog).getByRole("button", { name: /^Start chosen/ });
    expect(start).toBeDisabled();

    await userEvent.click(within(dialog).getByText("Ticket 2"));
    await userEvent.click(within(dialog).getByText("Ticket 5"));
    await userEvent.click(
      within(dialog).getByRole("button", { name: /^Start 2 chosen/ }),
    );

    expect(host.answer).toHaveBeenCalledWith({
      id: ID,
      burstAt: SINCE,
      start: { kind: "chosen", eventIds: [idOf(2), idOf(5)] },
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it.each([
    ["Start all", "all"],
    ["Start none", "none"],
  ])("%s answers for every event, shown or not", async (label, kind) => {
    answered("answered", 0);
    const dialog = await openChoice();

    await userEvent.click(within(dialog).getByRole("button", { name: label }));

    expect(host.answer).toHaveBeenCalledWith({
      id: ID,
      burstAt: SINCE,
      start: { kind },
    });
  });

  it("is chosen from the keyboard: one stop for the list, arrows inside", async () => {
    answered("answered", 1);
    const dialog = await openChoice();
    const [one, two, three] = within(dialog).getAllByRole("checkbox");
    expect(one).toHaveFocus();

    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(three).toHaveFocus();
    await userEvent.keyboard("{ArrowUp} ");
    expect(two).toBeChecked();
    await userEvent.tab();
    expect(
      within(dialog).getByRole("button", { name: "Start none" }),
    ).toHaveFocus();
  });

  it("says calmly that nothing changed when it was answered elsewhere", async () => {
    answered("gone", 0);
    const dialog = await openChoice();

    await userEvent.click(
      within(dialog).getByRole("button", { name: "Start all" }),
    );

    await waitFor(() => {
      expect(host.notice).toHaveBeenCalledWith("BURST.GONE");
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps the choice on screen when the host refuses", async () => {
    host.answer.mockRejectedValue(new Error("no"));
    const dialog = await openChoice();
    await userEvent.click(within(dialog).getByText("Ticket 2"));

    await userEvent.click(
      within(dialog).getByRole("button", { name: /^Start 1 chosen/ }),
    );

    await waitFor(() => {
      expect(host.notice).toHaveBeenCalledWith("BURST.NOT_ANSWERED");
    });
    expect(
      within(dialog).getByRole("checkbox", { name: /^Ticket 2 / }),
    ).toBeChecked();
  });
});

describe("the history", () => {
  it("names each run by its event, with who and when", async () => {
    hostRan(eventRun(42, { title: "Refund sent twice" }));
    openAt(PAGE);

    const row = await screen.findByRole("listitem");
    expect(row).toHaveTextContent("Refund sent twice");
    expect(row).toHaveTextContent("Ada");
    expect(row).toHaveTextContent("Today 08:42");
    expect(row).toHaveTextContent("Done");
  });

  it("says why an event that does not fit the flow was skipped, and what to check", async () => {
    hostRan(
      eventRun(1, {
        title: "No description",
        status: "skipped",
        skipReason: "unfit",
      }),
    );
    openAt(PAGE);

    expect(
      await screen.findByText(
        "Skipped: what the tool found does not fit the flow. Check what fills its inputs.",
      ),
    ).toBeVisible();
  });

  it("puts what is queued apart, in the order the host gives, with how many more wait", async () => {
    const queued = [
      eventRun(10, { title: "First", status: "queued" }),
      eventRun(20, { title: "Second", status: "queued" }),
    ];
    const shown = triggeredAutomation({ queued: 130 });
    host.list.mockResolvedValue({ automations: [shown] });
    host.get.mockResolvedValue({ automation: detailOf(shown, { queued }) });
    hostRan(eventRun(5, { title: "Under way", status: "working" }));
    openAt(PAGE);

    const queue = await screen.findByRole("list", { name: "Queued" });
    expect(
      within(queue)
        .getAllByRole("listitem")
        .map((row) => row.textContent),
    ).toEqual([
      expect.stringContaining("First"),
      expect.stringContaining("Second"),
    ]);
    expect(screen.getByText("and 128 more")).toBeVisible();
    const runs = screen.getByRole("list", { name: "Runs" });
    expect(within(runs).getAllByRole("listitem")).toHaveLength(1);
    expect(host.occurrences).toHaveBeenCalledOnce();
  });

  it("sets a queued run aside at once, and puts it back when the host refuses", async () => {
    const answer = Promise.withResolvers<{ occurrence: null }>();
    host.skip.mockReturnValue(answer.promise);
    hostQueued(eventRun(10, { title: "First", status: "queued" }));
    openAt(PAGE);

    await userEvent.click(
      await screen.findByRole("button", { name: "Skip First" }),
    );

    expect(
      screen.queryByRole("list", { name: "Queued" }),
    ).not.toBeInTheDocument();
    expect(await trigger()).not.toHaveTextContent("queued");
    expect(host.skip).toHaveBeenCalledWith({ id: idOf(10) });
    answer.reject(new Error("no"));
    expect(await screen.findByRole("list", { name: "Queued" })).toBeVisible();
    expect(host.notice).toHaveBeenCalledWith("HELD.NOT_SKIPPED");
  });

  it("keeps a skipped run out of the queue and shows it in the history", async () => {
    hostQueued(eventRun(10, { title: "First", status: "queued" }));
    host.skip.mockImplementation(() => {
      hostQueued();
      hostRan(
        eventRun(10, {
          title: "First",
          status: "skipped",
          skipReason: "by-you",
        }),
      );
      return Promise.resolve({ occurrence: null });
    });
    openAt(PAGE);

    await userEvent.click(
      await screen.findByRole("button", { name: "Skip First" }),
    );

    expect(await screen.findByText("Skipped by you")).toBeVisible();
    expect(
      screen.queryByRole("list", { name: "Queued" }),
    ).not.toBeInTheDocument();
  });

  it("moves the keyboard to the next run to skip, then to the runs", async () => {
    host.skip.mockReturnValue(new Promise(() => undefined));
    hostQueued(
      eventRun(10, { title: "First", status: "queued" }),
      eventRun(20, { title: "Second", status: "queued" }),
    );
    openAt(PAGE);
    (await screen.findByRole("button", { name: "Skip First" })).focus();

    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Skip Second" })).toHaveFocus();

    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("heading", { name: "Runs" })).toHaveFocus();
    expect(host.skip).toHaveBeenCalledTimes(2);
  });

  it("skips one run however long the key is held", async () => {
    host.skip.mockReturnValue(new Promise(() => undefined));
    hostQueued(
      eventRun(10, { title: "First", status: "queued" }),
      eventRun(20, { title: "Second", status: "queued" }),
    );
    openAt(PAGE);
    (await screen.findByRole("button", { name: "Skip First" })).focus();

    await userEvent.keyboard("{Enter>4/}");

    expect(host.skip).toHaveBeenCalledOnce();
  });
});
