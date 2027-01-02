import type { DiffLine } from "@repo/passage/diff-lines";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ChangeCard } from "~/features/reader/components/markdown/change-card";
import { unitTextOf } from "~/features/reader/lib/anchor/unit-roots";
import { textOf } from "~/features/reader/lib/anchor/visible-text";
import type { ReaderLinks } from "~/features/reader/lib/reader-document";

const LINKS: ReaderLinks = {
  resolvePaths: () => Promise.resolve(new Map()),
  onOpenPath: () => undefined,
  onOpenLink: () => undefined,
  editorName: "Zed",
};

const observers: FakeIntersectionObserver[] = [];

class FakeIntersectionObserver {
  public readonly observed = new Set<Element>();
  private readonly report: IntersectionObserverCallback;

  public constructor(report: IntersectionObserverCallback) {
    this.report = report;
    observers.push(this);
  }

  public observe(target: Element): void {
    this.observed.add(target);
  }

  public disconnect(): void {
    this.observed.clear();
  }

  public show(near: readonly Element[]): void {
    const entries = [...this.observed].map(
      (target) =>
        ({
          target,
          isIntersecting: near.includes(target),
        }) as unknown as IntersectionObserverEntry,
    );
    this.report(entries, this as unknown as IntersectionObserver);
  }
}

function diffOf(count: number): DiffLine[] {
  return Array.from({ length: count }, (_, index) => ({
    kind: "context",
    before: index + 1,
    after: index + 1,
    text: ` line ${index}`,
  }));
}

function cardOf(count: number) {
  return (
    <ChangeCard
      block={{
        kind: "change",
        path: "notes.unknown",
        headingHtml: "<h2>notes.unknown</h2>",
        notesHtml: [],
        diff: diffOf(count),
        added: 0,
        removed: 0,
        lines: [0, 1],
        height: 0,
        gap: 0,
        text: "",
        anchor: null,
        units: [],
      }}
      targets={new Map()}
      links={LINKS}
      fingerprint="notes"
      index={0}
    />
  );
}

function diffOnScreen(): HTMLElement {
  return screen.getByText(
    (_, element) => element?.hasAttribute("data-diff") === true,
  );
}

function slices(): Element[] {
  return [...document.querySelectorAll("[data-slice]")];
}

beforeEach(() => {
  observers.length = 0;
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("draws an ordinary diff in one piece and watches nothing", () => {
  render(cardOf(400));

  expect(slices()).toHaveLength(0);
  expect(observers).toHaveLength(0);
});

it("keeps every line, in order, in the text that find and the anchors read of a long diff", () => {
  render(cardOf(950));

  const text = diffOf(950)
    .map((line) => line.text)
    .join("\n");
  expect(slices()).toHaveLength(10);
  expect(textOf(document.body).text).toContain(text.trimStart());
  expect(unitTextOf(diffOnScreen()).text).toBe(text.replaceAll(/^ /gmu, ""));
});

it("marks the slices near the view, and unmarks those that left it", () => {
  render(cardOf(1000));
  const [first, second, third] = slices();
  if (first === undefined || second === undefined || third === undefined) {
    throw new Error("no slices");
  }

  act(() => observers[0]?.show([first, second]));
  expect(first).toHaveAttribute("data-near");
  expect(second).toHaveAttribute("data-near");
  expect(third).not.toHaveAttribute("data-near");

  act(() => observers[0]?.show([third]));
  expect(first).not.toHaveAttribute("data-near");
  expect(third).toHaveAttribute("data-near");
});

it("watches the slices a rewritten document adds, and none once unmounted", () => {
  const view = render(cardOf(500));
  expect(observers.at(-1)?.observed.size).toBe(5);

  view.rerender(cardOf(720));
  expect(observers.at(-1)?.observed.size).toBe(8);
  expect(observers[0]?.observed.size).toBe(0);

  view.unmount();
  expect(observers.at(-1)?.observed.size).toBe(0);
});
