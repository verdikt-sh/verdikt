import { ORPCError } from "@orpc/client";
import type { DiagnosticsInput } from "@repo/sdk";
import { tracingRequests } from "@repo/sdk/exception-codes";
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
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { preferencesShowing } from "~/__tests__/server-state";
import { Toaster } from "~/components/ui/sonner";
import { ProblemReportContainer } from "~/features/problem-report/problem-report.container";
import { notifyFailure } from "~/lib/notify";
import { askProblemReport } from "~/lib/problem-report-ask";

const ON_SCREEN = "0196a3c0-0000-7000-8000-000000000002";
const FAILED = "0196a3c0-0000-7000-8000-000000000003";
const ISSUE_URL = "https://github.com/verdikt-sh/verdikt/issues/288";

const host = vi.hoisted(() => ({
  diagnostics: vi.fn<(input: DiagnosticsInput) => Promise<unknown>>(),
  openOutside: vi.fn<(url: string) => void>(),
}));

vi.mock("~/lib/open-outside", () => ({ openOutside: host.openOutside }));

vi.mock("zustand", () => import("~/__tests__/resettable-stores"));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    preference: {
      get: () =>
        Promise.resolve({
          ...preferencesShowing(null),
          reportWriter: "as-is",
        }),
    },
    problemReport: {
      diagnostics: host.diagnostics as never,
      draft: ({ words }) =>
        Promise.resolve({
          title: words,
          type: "Bug",
          writer: null,
          sections: [],
          marker: "<!-- verdikt:from-app -->",
          writingHeadings: { Bug: "Steps", Feature: "Proposal" },
          hidden: [],
        }),
      tracker: () => Promise.resolve({ signedIn: true }),
      create: () => Promise.resolve({ number: 288, url: ISSUE_URL }),
    },
  });
});

beforeEach(async () => {
  const { resetStores } = await import("~/__tests__/resettable-stores");
  resetStores();
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  host.openOutside.mockReset();
  host.diagnostics.mockReset().mockResolvedValue({ text: "DIAG", hidden: [] });
});

async function showSession() {
  const root = createRootRoute({
    component: () => (
      <>
        <ProblemReportContainer />
        <Toaster />
        <Outlet />
      </>
    ),
  });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/tasks/$taskId/sessions/$sessionId",
        component: () => <textarea aria-label="Terminal" />,
      }),
    ]),
    history: createMemoryHistory({
      initialEntries: [`/tasks/t1/sessions/${ON_SCREEN}`],
    }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return screen.findByRole("textbox", { name: "Terminal" });
}

async function failedCall(input: object): Promise<unknown> {
  const link = tracingRequests(() =>
    Promise.resolve({
      call: () => Promise.reject(new ORPCError("EXPORT.FAILED")),
    }),
  );
  return link
    .call(["session", "stop"], input, { context: {} })
    .catch((error: unknown) => error);
}

async function reportFromToast(): Promise<HTMLElement> {
  const report = await screen.findByRole("button", { name: "Report" });
  act(() => {
    report.focus();
  });
  fireEvent.click(report);
  return screen.findByRole("textbox", { name: "What happened?" });
}

it("reports a failed copy of the diagnostics from its notice, about the session on screen", async () => {
  await showSession();
  host.diagnostics.mockRejectedValueOnce(new Error("down"));
  act(() => {
    askProblemReport("copy-diagnostics");
  });
  expect(
    await screen.findByText("Couldn't copy the diagnostics"),
  ).toBeInTheDocument();

  await reportFromToast();

  expect(host.diagnostics).toHaveBeenLastCalledWith({
    sessionId: ON_SCREEN,
    failure: expect.objectContaining({ code: "DIAGNOSTICS.NOT_COPIED" }),
    screen: "/tasks/$taskId/sessions/$sessionId",
  });
});

it("reports a failed call from its notice, about the session it concerned, and gives the focus back", async () => {
  const terminal = await showSession();
  act(() => {
    terminal.focus();
  });
  const error = await failedCall({ sessionId: FAILED });
  act(() => {
    notifyFailure(error, "CHANGE.NOT_SAVED");
  });

  const box = await reportFromToast();

  expect(host.diagnostics).toHaveBeenLastCalledWith(
    expect.objectContaining({
      sessionId: FAILED,
      failure: expect.objectContaining({ procedure: "session.stop" }),
    }),
  );
  await waitFor(() => {
    expect(box).toHaveFocus();
  });
  fireEvent.keyDown(box, { key: "Escape" });
  await waitFor(() => {
    expect(terminal).toHaveFocus();
  });
});

it("says the issue was created, and opens it on GitHub", async () => {
  await showSession();
  act(() => {
    askProblemReport("report");
  });
  fireEvent.change(
    await screen.findByRole("textbox", { name: "What happened?" }),
    { target: { value: "The list is empty." } },
  );
  fireEvent.click(screen.getByRole("button", { name: "Review" }));
  const create = await screen.findByRole("button", { name: /^Create issue/u });
  await waitFor(() => {
    expect(create).toBeEnabled();
  });
  fireEvent.click(create);

  expect(await screen.findByText("Issue #288 created")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open on GitHub" }));
  expect(host.openOutside).toHaveBeenCalledExactlyOnceWith(ISSUE_URL);
  await waitFor(() => {
    expect(screen.queryByText("Issue #288 created")).not.toBeInTheDocument();
  });
});
