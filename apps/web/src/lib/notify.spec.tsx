import { ORPCError } from "@orpc/client";
import { failedRequestOf, tracingRequests } from "@repo/sdk/exception-codes";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Toaster } from "~/components/ui/sonner";
import {
  notify,
  notifyDismissible,
  notifyFailure,
  notifyFixedFailure,
  notifyReportable,
  notifyRetryable,
  notifySaveRefused,
  notifyUndoable,
  notifyUntilDismissed,
  notifyWithAction,
  onToasterRequested,
  toasterRequested,
} from "~/lib/notify";
import { onPageAsk } from "~/lib/problem-report-ask";

const NOT_SAVED = "Couldn't save your change";

afterEach(() => {
  vi.restoreAllMocks();
});

function toastSaying(text: string): HTMLElement {
  const item = screen
    .getAllByRole("listitem")
    .find((listItem) => listItem.textContent.includes(text));
  if (item === undefined) throw new Error(`no toast says ${text}`);
  return item;
}

it("asks for the toaster on the first notice, and not before", () => {
  const listener = vi.fn();
  const stop = onToasterRequested(listener);
  expect(toasterRequested()).toBe(false);

  notifySaveRefused(null);

  expect(toasterRequested()).toBe(true);
  expect(listener).toHaveBeenCalledOnce();
  stop();
});

it("says a refused save with its detail and a Try again that runs the retry", async () => {
  render(<Toaster />);
  const retry = vi.fn();

  notifySaveRefused(null, retry);

  expect(await screen.findByText(NOT_SAVED)).toBeInTheDocument();
  expect(screen.getByText("Try again in a moment.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalledOnce();
});

it("says a refusal with the reason its caller gives and a Try again that runs the retry", async () => {
  render(<Toaster />);
  const retry = vi.fn();

  notifyRetryable("TASK.NOT_ARCHIVED", {
    error: null,
    detail: "The disk is full, so Verdikt could not save.",
    onRetry: retry,
  });

  expect(
    await screen.findByText("Couldn't archive the task"),
  ).toBeInTheDocument();
  expect(
    screen.getByText("The disk is full, so Verdikt could not save."),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalledOnce();
});

it("shows no retry when the caller gives none", async () => {
  render(<Toaster />);

  notifySaveRefused(null);

  expect(await screen.findByText(NOT_SAVED)).toBeInTheDocument();
  expect(
    within(toastSaying(NOT_SAVED))
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label")),
  ).toEqual(["Dismiss", null]);
});

it("drops the retry of a refusal still on screen when the next refusal gives none", async () => {
  render(<Toaster />);
  const retry = vi.fn();
  notifySaveRefused(null, retry);
  expect(
    await screen.findByRole("button", { name: "Try again" }),
  ).toBeInTheDocument();

  notifySaveRefused(null);

  await vi.waitFor(() => {
    expect(
      screen.queryByRole("button", { name: "Try again" }),
    ).not.toBeInTheDocument();
  });
  expect(screen.getByText(NOT_SAVED)).toBeInTheDocument();
  expect(retry).not.toHaveBeenCalled();
});

it("updates the toast of a refusal said twice instead of stacking a second one", async () => {
  render(<Toaster />);

  notifySaveRefused(null);
  notifySaveRefused(null);

  expect(await screen.findByText(NOT_SAVED)).toBeInTheDocument();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.getAllByText(NOT_SAVED)).toHaveLength(1);
});

async function waitForItToClose(text: string): Promise<void> {
  for (let waited = 0; waited < 7000; waited += 50) {
    if (toastSaying(text).getAttribute("data-removed") === "true") return;
    await vi.advanceTimersByTimeAsync(50);
  }
}

it("says a refusal that comes while the toast of the last one closes by itself in a toast that stays", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.useFakeTimers();
  try {
    render(<Toaster />);
    notifySaveRefused(null);
    await vi.advanceTimersByTimeAsync(100);
    await waitForItToClose(NOT_SAVED);
    expect(toastSaying(NOT_SAVED)).toHaveAttribute("data-removed", "true");

    notifySaveRefused(null);
    await vi.advanceTimersByTimeAsync(1000);

    await vi.waitFor(() => {
      expect(screen.getAllByText(NOT_SAVED)).toHaveLength(1);
    });
    expect(toastSaying(NOT_SAVED)).toHaveAttribute("data-removed", "false");
  } finally {
    vi.useRealTimers();
  }
});

it("says again a refusal of the retry that Try again ran, though Try again closes the toast", async () => {
  render(<Toaster />);
  const retry = vi.fn(() => {
    notifySaveRefused(null, retry);
  });
  notifySaveRefused(null, retry);

  const tryAgain = await screen.findByRole("button", { name: "Try again" });
  const refused = toastSaying(NOT_SAVED);
  fireEvent.click(tryAgain);
  await waitFor(() => {
    expect(refused).not.toBeInTheDocument();
  });

  expect(retry).toHaveBeenCalledOnce();
  expect(toastSaying(NOT_SAVED)).toHaveAttribute("data-removed", "false");
  expect(screen.getAllByText(NOT_SAVED)).toHaveLength(1);
});

it("says a neutral notice in a toast that carries no action", async () => {
  render(<Toaster />);

  notify("INSTALL_COMMAND.COPIED");

  expect(await screen.findByText("Install command copied")).toBeInTheDocument();
  const notice = toastSaying("Install command copied");
  expect(
    within(notice)
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label")),
  ).toEqual(["Dismiss"]);
  expect(notice).not.toHaveAttribute("data-type", "error");
});

it("closes a toast from its Dismiss button", async () => {
  render(<Toaster />);

  notify("INSTALL_COMMAND.COPIED");

  const notice = await screen.findByText("Install command copied");
  fireEvent.click(
    within(toastSaying("Install command copied")).getByRole("button", {
      name: "Dismiss",
    }),
  );

  await vi.waitFor(() => {
    expect(notice).not.toBeInTheDocument();
  });
});

it("fills a notice with the values its caller gives", async () => {
  render(<Toaster />);

  notify("SERVER.SESSION_ENDED", { organisation: "Northwind" });

  expect(
    await screen.findByText("You were signed out of Northwind."),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "Verdikt is in solo mode. What is on this device stays here.",
    ),
  ).toBeInTheDocument();
});

it("says a removal with what was removed and an Undo that takes back that removal only", async () => {
  render(<Toaster />);
  const undoTmux = vi.fn();
  const undoLazygit = vi.fn();

  notifyUndoable("CUSTOM_COMMAND.REMOVED", {
    detail: "tmux window",
    onUndo: undoTmux,
  });
  notifyUndoable("CUSTOM_COMMAND.REMOVED", {
    detail: "Lazygit",
    onUndo: undoLazygit,
  });

  expect(await screen.findByText("tmux window")).toBeInTheDocument();
  const lazygit = await screen.findByText("Lazygit");
  expect(screen.getAllByText("Custom command removed")).toHaveLength(2);
  const tmuxToast = toastSaying("tmux window");
  expect(tmuxToast).not.toHaveAttribute("data-type", "error");
  fireEvent.click(within(tmuxToast).getByRole("button", { name: "Undo" }));

  expect(undoTmux).toHaveBeenCalledOnce();
  expect(undoLazygit).not.toHaveBeenCalled();
  expect(lazygit).toBeInTheDocument();
});

it("hands the focus back to the page when Undo runs, so the caller can move it", async () => {
  render(
    <>
      <button type="button">Move Lazygit</button>
      <Toaster />
    </>,
  );
  const page = screen.getByRole("button", { name: "Move Lazygit" });
  page.focus();
  const undoTmux = vi.fn();
  notifyUndoable("CUSTOM_COMMAND.REMOVED", {
    detail: "tmux window",
    onUndo: undoTmux,
  });
  const undo = await screen.findByRole("button", { name: "Undo" });

  undo.focus();
  fireEvent.click(undo);

  expect(undoTmux).toHaveBeenCalledOnce();
  expect(page).toHaveFocus();
});

it("takes an Undo toast away when its caller drops it", async () => {
  render(<Toaster />);

  const drop = notifyUndoable("CUSTOM_COMMAND.REMOVED", {
    detail: "tmux window",
    onUndo: vi.fn(),
  });
  expect(await screen.findByText("tmux window")).toBeInTheDocument();
  drop();

  await vi.waitFor(() => {
    expect(screen.queryByText("tmux window")).not.toBeInTheDocument();
  });
});

it("takes a plain notice away when its caller drops it, and that one only", async () => {
  render(<Toaster />);

  const drop = notifyDismissible("COMMENT.DELETED");
  notifyDismissible("COMMENT.DELETED");
  await vi.waitFor(() => {
    expect(screen.getAllByText("Comment deleted")).toHaveLength(2);
  });
  drop();

  await vi.waitFor(() => {
    expect(screen.getAllByText("Comment deleted")).toHaveLength(1);
  });
});

it("leaves a trace when the toasts cannot load, and throws nothing at the caller", async () => {
  vi.resetModules();
  vi.doMock("~/components/ui/sonner", () => {
    throw new Error("chunk not found");
  });
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const fresh = await import("~/lib/notify");

  fresh.notifySaveRefused(null);
  fresh.notifySaveRefused(null);

  await vi.waitFor(() => {
    expect(logged).toHaveBeenCalledOnce();
  });
  expect(await fresh.loadSonner()).toBeNull();
  vi.doUnmock("~/components/ui/sonner");
});

it("says a notice filled with its values and an action that runs what its caller gives", async () => {
  render(<Toaster />);
  const reveal = vi.fn();

  notifyWithAction("EXPORT.DONE", {
    values: { file: "~/Downloads/verdikt-export-2026-11-13.zip" },
    onAction: reveal,
  });

  expect(
    await screen.findByText("Exported a copy of your work"),
  ).toBeInTheDocument();
  expect(
    screen.getByText("~/Downloads/verdikt-export-2026-11-13.zip"),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Show in folder" }));
  expect(reveal).toHaveBeenCalledOnce();
});

async function failedCall(input: object = {}): Promise<unknown> {
  const link = tracingRequests(() =>
    Promise.resolve({
      call: () => Promise.reject(new ORPCError("EXPORT.FAILED")),
    }),
  );
  return link
    .call(["export", "run"], input, { context: {} })
    .catch((error) => error);
}

describe("the Report of a failure", () => {
  const asked = vi.fn();
  let stop: (() => void) | null = null;

  beforeEach(() => {
    asked.mockReset();
    stop = onPageAsk(asked);
  });

  afterEach(() => {
    stop?.();
  });

  it("asks for a report of the failed request, anchored to its toast", async () => {
    render(<Toaster />);
    const error = await failedCall();
    const request = failedRequestOf(error);
    notifyFailure(error, "UNEXPECTED");
    const text = "Couldn't export a copy of your work";
    await screen.findByText(text);
    vi.spyOn(toastSaying(text), "getBoundingClientRect").mockReturnValue(
      new DOMRect(10, 20, 30, 40),
    );

    fireEvent.click(screen.getByRole("button", { name: "Report" }));

    expect(request).not.toBeNull();
    expect(asked).toHaveBeenCalledExactlyOnceWith("report", {
      failure: {
        code: "EXPORT.FAILED",
        requestId: request?.requestId,
        procedure: "export.run",
        at: expect.any(String),
      },
      anchor: new DOMRect(10, 20, 30, 40),
      sessionId: null,
      opener: null,
    });
    await vi.waitFor(() => {
      expect(screen.queryByText(text)).not.toBeInTheDocument();
    });
  });

  it("says a refusal in a warning whose Report a problem asks for a report of its code", async () => {
    render(<Toaster />);
    notifyReportable("SYNC.REFUSED_ONE", {
      organisation: "Northwind",
      title: "Fix login redirect",
      server: "verdikt.northwind.dev",
    });
    const text = "Northwind refused “Fix login redirect”";
    await screen.findByText(text);
    expect(
      screen.getByText(
        "It belongs to another member on verdikt.northwind.dev, so it stays on this device only.",
      ),
    ).toBeInTheDocument();
    vi.spyOn(toastSaying(text), "getBoundingClientRect").mockReturnValue(
      new DOMRect(10, 20, 30, 40),
    );

    fireEvent.click(screen.getByRole("button", { name: "Report a problem" }));

    expect(asked).toHaveBeenCalledExactlyOnceWith("report", {
      failure: {
        code: "SYNC.REFUSED_ONE",
        requestId: null,
        procedure: null,
        at: expect.any(String),
      },
      anchor: new DOMRect(10, 20, 30, 40),
      sessionId: null,
      opener: null,
    });
  });

  it("names the session the failed request was about", async () => {
    render(<Toaster />);
    const sessionId = "0196a3c0-0000-7000-8000-000000000003";
    notifyFailure(await failedCall({ sessionId }), "UNEXPECTED");
    await screen.findByText("Couldn't export a copy of your work");

    fireEvent.click(screen.getByRole("button", { name: "Report" }));

    expect(asked.mock.lastCall?.[1]).toMatchObject({ sessionId });
  });

  it("says the fallback of a failure without a code, filled with its values", async () => {
    render(<Toaster />);
    notifyFailure(new Error("boom"), {
      code: "OPEN_IN.APP_MISSING",
      values: { name: "Zed" },
    });

    expect(
      await screen.findByText("Could not open in Zed"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Report" }));
    expect(asked.mock.lastCall?.[1]).toMatchObject({
      failure: { code: "OPEN_IN.APP_MISSING", requestId: null },
    });
  });

  it("reports the host's code under the page's own words", async () => {
    render(<Toaster />);
    notifyFixedFailure(await failedCall(), "ACCESS_LINK.NOT_REVOKED");

    expect(
      await screen.findByText("Couldn't cancel the link"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Report" }));
    expect(asked.mock.lastCall?.[1]).toMatchObject({
      failure: { code: "EXPORT.FAILED" },
    });
  });

  it("comes after the retry, which stays the first button", async () => {
    render(<Toaster />);
    const error = await failedCall();
    notifySaveRefused(error, vi.fn());
    await screen.findByText(NOT_SAVED);

    const names = within(toastSaying(NOT_SAVED))
      .getAllByRole("button")
      .map((button) => button.textContent);
    expect(names.slice(-2)).toEqual(["Try again", "Report"]);
    fireEvent.click(screen.getByRole("button", { name: "Report" }));
    expect(asked.mock.lastCall?.[1]).toMatchObject({
      failure: { code: "EXPORT.FAILED", procedure: "export.run" },
    });
  });

  it("is not offered by a notice that is not a failure", async () => {
    render(<Toaster />);
    notifyWithAction("EXPORT.DONE", {
      values: {},
      success: true,
      onAction: vi.fn(),
    });

    await screen.findByText("Exported a copy of your work");
    expect(
      screen.queryByRole("button", { name: "Report" }),
    ).not.toBeInTheDocument();
  });
});

describe("a toast a test leaves open", () => {
  it("is open at the end of its test", async () => {
    render(<Toaster />);

    notifySaveRefused(null);

    expect(await screen.findByText(NOT_SAVED)).toBeInTheDocument();
  });

  it("does not show again in the next test", async () => {
    render(<Toaster />);

    notifyWithAction("EXPORT.DONE", {
      values: { file: "~/Downloads/verdikt-export-2026-11-13.zip" },
      onAction: vi.fn(),
    });

    expect(
      await screen.findByText("Exported a copy of your work"),
    ).toBeInTheDocument();
    expect(screen.queryByText(NOT_SAVED)).not.toBeInTheDocument();
  });
});

it.each([
  [
    "FLOW_START.SCRIPT_GONE",
    "The task's branch does not have scripts/check.sh, scripts/tag.sh",
  ],
  [
    "FLOW_START.SCRIPT_UNREADABLE",
    "Verdikt cannot read scripts/check.sh, scripts/tag.sh",
  ],
] as const)("names the files a refusal of %s carries", async (code, text) => {
  render(<Toaster />);

  notifyFailure(
    new ORPCError(code, {
      data: { scripts: ["scripts/check.sh", "scripts/tag.sh"] },
    }),
    "TASK.NOT_CREATED",
  );

  expect(await screen.findByText(text)).toBeInTheDocument();
});

it("says why the files of a task cannot change", async () => {
  render(<Toaster />);
  const reason =
    "The session “Tidy up” is at work in this task: wait for its end or stop it first.";

  notifyFailure(
    new ORPCError("CHECKPOINT.CODE_STAYS", { data: { reason } }),
    "FLOW.RUN_NOT_STARTED_AGAIN",
  );

  expect(
    await screen.findByText("The files of this task cannot change now"),
  ).toBeInTheDocument();
  expect(screen.getByText(reason)).toBeInTheDocument();
});

it("keeps a notice about each task on screen until it is dismissed", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  render(<Toaster />);

  for (const title of ["billing", "limits"]) {
    notifyUntilDismissed("TASK.RESTORED_OVER", {
      about: title,
      values: { title, files: "logo.png", commit: "0123456789" },
    });
  }
  await screen.findByText(/^limits/);
  await vi.advanceTimersByTimeAsync(60_000);

  expect(toastSaying("billing · logo.png")).toBeInTheDocument();
  fireEvent.click(
    within(toastSaying("limits · logo.png")).getByRole("button", {
      name: "Dismiss",
    }),
  );
  await vi.advanceTimersByTimeAsync(1000);

  expect(screen.queryByText(/^limits/)).not.toBeInTheDocument();
  expect(toastSaying("billing · logo.png")).toBeInTheDocument();
  vi.useRealTimers();
});
