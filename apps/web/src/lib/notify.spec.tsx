import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Toaster } from "~/components/ui/sonner";
import {
  notify,
  notifyDismissible,
  notifyRetryable,
  notifySaveRefused,
  notifyUndoable,
  notifyWithAction,
  onToasterRequested,
  toasterRequested,
} from "~/lib/notify";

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

  notifySaveRefused();

  expect(toasterRequested()).toBe(true);
  expect(listener).toHaveBeenCalledOnce();
  stop();
});

it("says a refused save with its detail and a Try again that runs the retry", async () => {
  render(<Toaster />);
  const retry = vi.fn();

  notifySaveRefused(retry);

  expect(await screen.findByText(NOT_SAVED)).toBeInTheDocument();
  expect(screen.getByText("Try again in a moment.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalledOnce();
});

it("says a refusal with the reason its caller gives and a Try again that runs the retry", async () => {
  render(<Toaster />);
  const retry = vi.fn();

  notifyRetryable("TASK.NOT_ARCHIVED", {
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

it("shows no action when the caller gives no retry", async () => {
  render(<Toaster />);

  notifySaveRefused();

  expect(await screen.findByText(NOT_SAVED)).toBeInTheDocument();
  expect(
    within(toastSaying(NOT_SAVED))
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label")),
  ).toEqual(["Dismiss"]);
});

it("drops the retry of a refusal still on screen when the next refusal gives none", async () => {
  render(<Toaster />);
  const retry = vi.fn();
  notifySaveRefused(retry);
  expect(
    await screen.findByRole("button", { name: "Try again" }),
  ).toBeInTheDocument();

  notifySaveRefused();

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

  notifySaveRefused();
  notifySaveRefused();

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
    notifySaveRefused();
    await vi.advanceTimersByTimeAsync(100);
    await waitForItToClose(NOT_SAVED);
    expect(toastSaying(NOT_SAVED)).toHaveAttribute("data-removed", "true");

    notifySaveRefused();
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
    notifySaveRefused(retry);
  });
  notifySaveRefused(retry);

  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await new Promise((resolve) => setTimeout(resolve, 400));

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
    screen.getByText("Verdikt is in solo mode. Your work is on this device."),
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

  fresh.notifySaveRefused();
  fresh.notifySaveRefused();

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
  fireEvent.click(screen.getByRole("button", { name: "Show in Finder" }));
  expect(reveal).toHaveBeenCalledOnce();
});

describe("a toast a test leaves open", () => {
  it("is open at the end of its test", async () => {
    render(<Toaster />);

    notifySaveRefused();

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
