import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ImageReader } from "~/features/reader/components/image/image-reader";
import { ACTUAL_SIZE } from "~/features/reader/lib/html/page-zoom";
import { documentZoom } from "~/features/reader/stores/document-zoom";

const SHOT = new Blob([Uint8Array.from([0x89, 0x50, 0x4e, 0x47])], {
  type: "image/png",
});

const createObjectURL = vi.fn<(blob: Blob) => string>();
const revokeObjectURL = vi.fn<(url: string) => void>();

let made = 0;

function freshKey(): string {
  made += 1;
  return `task:shot-${made}.png`;
}

beforeEach(() => {
  createObjectURL.mockReturnValue("blob:verdikt/shot");
  vi.stubGlobal(
    "URL",
    Object.assign(URL, { createObjectURL, revokeObjectURL }),
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  createObjectURL.mockReset();
  revokeObjectURL.mockReset();
});

it("shows the image from a blob URL named after the file, and revokes the URL when it leaves", () => {
  const { unmount } = render(
    <ImageReader tabKey={freshKey()} name="shot.png" file={SHOT} />,
  );

  expect(screen.getByRole("img", { name: "shot.png" })).toHaveAttribute(
    "src",
    "blob:verdikt/shot",
  );
  expect(createObjectURL).toHaveBeenCalledWith(SHOT);

  unmount();

  expect(revokeObjectURL).toHaveBeenCalledWith("blob:verdikt/shot");
});

it("zooms in with +, out with -, and back to the actual size with 0", () => {
  const key = freshKey();
  render(<ImageReader tabKey={key} name="shot.png" file={SHOT} />);
  const reader = screen.getByRole("region", { name: "shot.png" });

  fireEvent.keyDown(reader, { key: "+" });
  fireEvent.keyDown(reader, { key: "+" });
  const zoomed = documentZoom.viewOf(key).zoom;
  fireEvent.keyDown(reader, { key: "-" });
  const less = documentZoom.viewOf(key).zoom;
  fireEvent.keyDown(reader, { key: "0" });

  expect(zoomed).toBeGreaterThan(1.5);
  expect(less).toBeLessThan(zoomed);
  expect(less).toBeGreaterThan(1);
  expect(documentZoom.viewOf(key)).toEqual(ACTUAL_SIZE);
});

it("zooms where the pointer is on a ctrl or cmd wheel, and leaves a plain wheel alone at actual size", () => {
  const key = freshKey();
  render(<ImageReader tabKey={key} name="shot.png" file={SHOT} />);
  const reader = screen.getByRole("region", { name: "shot.png" });

  fireEvent.wheel(reader, { deltaY: 100 });
  const plain = documentZoom.viewOf(key);
  fireEvent.wheel(reader, { deltaY: -100, metaKey: true });

  expect(plain).toEqual(ACTUAL_SIZE);
  expect(documentZoom.viewOf(key).zoom).toBeGreaterThan(1);
});
