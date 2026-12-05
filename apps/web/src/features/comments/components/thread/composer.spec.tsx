import type { CommentAuthor } from "@repo/sdk";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { TooltipProvider } from "~/components/ui/tooltip";
import { Composer } from "~/features/comments/components/thread/composer";

vi.mock("~/lib/host", () => ({ hostPlatform: "darwin" }));

const ADA: CommentAuthor = {
  id: "0190a4c0-0000-7000-8000-0000000000a1",
  name: "Ada",
};

function composerOf({
  docKey,
  onSubmit = () => undefined,
  onCancel = () => undefined,
}: {
  docKey: string;
  onSubmit?: (body: string) => void;
  onCancel?: () => void;
}) {
  return (
    <TooltipProvider>
      <Composer
        docKey={docKey}
        author={ADA}
        quote="limit every token"
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
    </TooltipProvider>
  );
}

it("shows the author, the quote, a Close button and a focused field with only the Comment action", () => {
  render(composerOf({ docKey: "task\nshown.md" }));

  const composer = screen.getByRole("group", { name: "New comment" });
  expect(within(composer).getByText("Ada")).toBeInTheDocument();
  expect(within(composer).getByText("limit every token")).toHaveClass(
    "line-clamp-2",
  );
  expect(
    within(composer).getByRole("textbox", { name: "Comment" }),
  ).toHaveFocus();
  expect(
    within(composer).queryByRole("button", { name: "Cancel" }),
  ).not.toBeInTheDocument();
  expect(
    within(composer).getByRole("button", { name: "Close" }),
  ).toBeInTheDocument();
  expect(
    within(composer).getByRole("button", { name: "Comment" }),
  ).toHaveAttribute("aria-disabled", "true");
});

it("shows ⌘ ↵ inside the Comment button, which keeps its name", () => {
  render(composerOf({ docKey: "task\nhint.md" }));

  const send = screen.getByRole("button", { name: "Comment" });
  expect(send).toHaveTextContent("⌘↵");
  expect(send).toHaveAttribute("aria-keyshortcuts", "Meta+Enter");
});

it("sends the trimmed comment with ⌘ ↵ only, and lets Enter add a line", () => {
  const onSubmit = vi.fn<(body: string) => void>();
  render(composerOf({ docKey: "task\nsend.md", onSubmit }));
  const field = screen.getByRole("textbox", { name: "Comment" });

  fireEvent.change(field, { target: { value: "First line" } });
  expect(fireEvent.keyDown(field, { key: "Enter" })).toBe(true);
  expect(onSubmit).not.toHaveBeenCalled();

  fireEvent.change(field, { target: { value: "  First line\nSecond  " } });
  fireEvent.keyDown(field, { key: "Enter", ctrlKey: true });
  expect(onSubmit).not.toHaveBeenCalled();
  fireEvent.keyDown(field, { key: "Enter", metaKey: true });

  expect(onSubmit).toHaveBeenCalledWith("First line\nSecond");
});

it("sends nothing while the comment is empty", () => {
  const onSubmit = vi.fn<(body: string) => void>();
  render(composerOf({ docKey: "task\nempty.md", onSubmit }));
  const field = screen.getByRole("textbox", { name: "Comment" });

  fireEvent.change(field, { target: { value: "   " } });
  fireEvent.click(screen.getByRole("button", { name: "Comment" }));
  fireEvent.keyDown(field, { key: "Enter", metaKey: true });

  expect(onSubmit).not.toHaveBeenCalled();
});

it("cancels on Escape and on Close", () => {
  const onCancel = vi.fn<() => void>();
  render(composerOf({ docKey: "task\ncancel.md", onCancel }));

  fireEvent.keyDown(screen.getByRole("textbox", { name: "Comment" }), {
    key: "Escape",
  });
  expect(onCancel).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Close" }));

  expect(onCancel).toHaveBeenCalledTimes(2);
});

it("keeps the comment being written when it mounts again", () => {
  const view = render(composerOf({ docKey: "task\nkept.md" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Comment" }), {
    target: { value: "Half a thought" },
  });
  view.unmount();

  render(composerOf({ docKey: "task\nkept.md" }));

  expect(screen.getByRole("textbox", { name: "Comment" })).toHaveValue(
    "Half a thought",
  );
});
