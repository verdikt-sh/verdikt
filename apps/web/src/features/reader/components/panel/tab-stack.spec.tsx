import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { TabStack } from "~/features/reader/components/panel/tab-stack";

vi.mock("~/features/reader/lib/engine/reader-engine", () => ({
  warmReaderEngine: () => undefined,
}));

vi.mock("~/features/reader/components/panel/tab-reader", () => ({
  TabReader: ({ path, live }: { path: string; live: boolean }) => (
    <p>{`${path} ${live ? "live" : "asleep"}`}</p>
  ),
}));

const NOTHING = () => undefined;

function stack(tabs: readonly string[], doc: string) {
  return (
    <TabStack
      state={{ taskId: "task", tabs, doc, full: false, place: {} }}
      source={{ kind: "task" }}
      focusOnShow={null}
      links={{
        resolvePaths: () => Promise.resolve(new Map()),
        onOpenPath: NOTHING,
        onOpenLink: NOTHING,
        editorName: "your editor",
      }}
      actions={{
        leaveOut: NOTHING,
        switchView: NOTHING,
        setView: NOTHING,
        clearLines: NOTHING,
        followAnchor: NOTHING,
        swap: NOTHING,
        compare: NOTHING,
      }}
    />
  );
}

it("keeps the page of a tab alive once it was shown, behind another tab", async () => {
  const view = render(stack(["a.html", "b.html", "notes.md"], "a.html"));
  expect(await screen.findByText("a.html live")).toBeInTheDocument();
  expect(await screen.findByText("b.html asleep")).toBeInTheDocument();

  view.rerender(stack(["a.html", "b.html", "notes.md"], "notes.md"));

  expect(screen.getByText("a.html live")).toBeInTheDocument();
  expect(await screen.findByText("notes.md asleep")).toBeInTheDocument();
});

it("moves no reader in the page when the tabs change places, since a moved frame loads again", async () => {
  const view = render(stack(["a.html", "b.html", "c.html"], "b.html"));
  await screen.findByText("b.html live");
  const moves = new MutationObserver(NOTHING);
  moves.observe(view.container, { childList: true, subtree: true });

  view.rerender(stack(["c.html", "b.html", "a.html"], "b.html"));

  expect(moves.takeRecords()).toEqual([]);
});
