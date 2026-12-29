import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type {
  PdfEngine,
  PdfFile,
  PdfPage,
} from "~/features/reader/components/pdf/pdf-engine";
import { PdfReader } from "~/features/reader/components/pdf/pdf-reader";

type Seen = (entries: { target: Element; isIntersecting: boolean }[]) => void;

const PDF = new Blob(["%PDF-1.7\n%%EOF\n"], { type: "application/pdf" });

const observers: { seen: Seen; watched: Set<Element> }[] = [];

class FakeIntersectionObserver {
  private readonly watched = new Set<Element>();

  public constructor(seen: Seen) {
    observers.push({ seen, watched: this.watched });
  }

  public observe(target: Element): void {
    this.watched.add(target);
  }

  public unobserve(target: Element): void {
    this.watched.delete(target);
  }

  public disconnect(): void {
    this.watched.clear();
  }
}

async function comesIntoView(target: Element): Promise<void> {
  await waitFor(() => {
    expect(observers.some(({ watched }) => watched.has(target))).toBe(true);
  });
  act(() => {
    for (const { seen, watched } of observers) {
      if (watched.has(target)) seen([{ target, isIntersecting: true }]);
    }
  });
}

function fakePage(): PdfPage & { draw: ReturnType<typeof vi.fn> } {
  return {
    width: 600,
    height: 800,
    draw: vi.fn(() => ({ done: Promise.resolve(), cancel: () => undefined })),
  };
}

function fakeEngine(pages: PdfPage[]) {
  const file: PdfFile & { destroy: ReturnType<typeof vi.fn> } = {
    pageCount: pages.length,
    page: (number) => Promise.resolve(pages[number - 1] ?? fakePage()),
    destroy: vi.fn(() => Promise.resolve()),
  };
  const engine: PdfEngine = { open: vi.fn(() => Promise.resolve(file)) };
  return { engine, file };
}

beforeEach(() => {
  observers.length = 0;
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(632);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("lays out every page, and draws a page only once it comes into view", async () => {
  const pages = [fakePage(), fakePage(), fakePage()];
  const { engine } = fakeEngine(pages);

  render(<PdfReader engine={engine} file={PDF} name="spec.pdf" />);
  const second = await screen.findByRole("img", { name: "Page 2 of 3" });

  expect(screen.getAllByRole("img")).toHaveLength(3);
  expect(pages[1]?.draw).not.toHaveBeenCalled();

  await comesIntoView(second);

  await waitFor(() => {
    expect(pages[1]?.draw).toHaveBeenCalledTimes(1);
  });
  expect(pages[0]?.draw).not.toHaveBeenCalled();
  expect(pages[2]?.draw).not.toHaveBeenCalled();
});

it("never draws a canvas larger than the pixel cap, however wide the panel", async () => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(40_000);
  const page = fakePage();
  const { engine } = fakeEngine([page]);

  render(<PdfReader engine={engine} file={PDF} name="spec.pdf" />);
  await comesIntoView(await screen.findByRole("img", { name: "Page 1 of 1" }));

  await waitFor(() => {
    expect(page.draw).toHaveBeenCalled();
  });
  const scale = Number(page.draw.mock.calls[0]?.[1]);
  expect(Math.floor(600 * scale) * Math.floor(800 * scale)).toBeLessThanOrEqual(
    16_777_216,
  );
});

it("destroys the document when the reader leaves", async () => {
  const { engine, file } = fakeEngine([fakePage()]);

  const { unmount } = render(
    <PdfReader engine={engine} file={PDF} name="spec.pdf" />,
  );
  await screen.findByRole("img", { name: "Page 1 of 1" });
  unmount();

  expect(file.destroy).toHaveBeenCalledTimes(1);
});

it("destroys a document that opens after the reader left", async () => {
  const { file } = fakeEngine([fakePage()]);
  const page = vi.spyOn(file, "page");
  const opening = Promise.withResolvers<PdfFile>();
  const engine: PdfEngine = { open: vi.fn(() => opening.promise) };

  const { unmount } = render(
    <PdfReader engine={engine} file={PDF} name="spec.pdf" />,
  );
  await waitFor(() => {
    expect(engine.open).toHaveBeenCalled();
  });
  unmount();
  opening.resolve(file);

  await waitFor(() => {
    expect(file.destroy).toHaveBeenCalledTimes(1);
  });
  expect(page).not.toHaveBeenCalled();
});

it("says the PDF could not be read when the engine refuses it", async () => {
  const engine: PdfEngine = {
    open: () => Promise.reject(new Error("Invalid PDF structure")),
  };

  render(<PdfReader engine={engine} file={PDF} name="spec.pdf" />);

  expect(await screen.findByText("spec.pdf could not be read")).toBeVisible();
});
