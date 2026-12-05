import { act, fireEvent, render, screen } from "@testing-library/react";
import { Check, MessageSquarePlus } from "lucide-react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  SelectionBubble,
  SelectionBubbleAction,
  SelectionBubbleSeparator,
} from "~/components/ui/selection-bubble";

const outside: HTMLElement[] = [];

function rect(): DOMRect {
  return new DOMRect(10, 20, 40, 16);
}

afterEach(() => {
  document.getSelection()?.removeAllRanges();
  for (const element of outside.splice(0)) element.remove();
});

describe("SelectionBubble", () => {
  it("shows nothing without an anchor", () => {
    render(
      <SelectionBubble anchor={null}>
        <SelectionBubbleAction
          icon={MessageSquarePlus}
          onPress={() => undefined}
        >
          Comment
        </SelectionBubbleAction>
      </SelectionBubble>,
    );
    expect(
      screen.queryByRole("button", { name: "Comment" }),
    ).not.toBeInTheDocument();
  });

  it("offers its actions over the selection and keeps the selection on press", () => {
    const paragraph = document.createElement("p");
    paragraph.textContent = "We limit every token.";
    outside.push(paragraph);
    document.body.append(paragraph);
    const text = document
      .createTreeWalker(paragraph, NodeFilter.SHOW_TEXT)
      .nextNode();
    if (!(text instanceof Text)) throw new Error("no text");
    act(() => {
      document.getSelection()?.setBaseAndExtent(text, 3, text, 8);
    });
    const comment = vi.fn<() => void>();
    const approve = vi.fn<() => void>();

    render(
      <SelectionBubble anchor={{ rect, context: paragraph }}>
        <SelectionBubbleAction icon={MessageSquarePlus} onPress={comment}>
          Comment
        </SelectionBubbleAction>
        <SelectionBubbleSeparator />
        <SelectionBubbleAction icon={Check} onPress={approve}>
          Approve
        </SelectionBubbleAction>
      </SelectionBubble>,
    );
    const commentButton = screen.getByRole("button", { name: "Comment" });
    const approveButton = screen.getByRole("button", { name: "Approve" });

    expect(fireEvent.mouseDown(commentButton)).toBe(false);
    expect(fireEvent.mouseDown(approveButton)).toBe(false);
    fireEvent.click(commentButton);
    expect(comment).toHaveBeenCalledOnce();
    expect(approve).not.toHaveBeenCalled();
    fireEvent.click(approveButton);
    expect(approve).toHaveBeenCalledOnce();
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(document.getSelection()?.toString()).toBe("limit");
  });
});
