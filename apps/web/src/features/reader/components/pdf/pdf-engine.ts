import type { PDFPageProxy } from "pdfjs-dist";

import { loadedCode } from "~/lib/loaded-code";

type PdfDrawing = { done: Promise<void>; cancel: () => void };

export type PdfPage = {
  width: number;
  height: number;
  draw: (canvas: HTMLCanvasElement, scale: number) => PdfDrawing;
};

export type PdfFile = {
  pageCount: number;
  page: (number: number) => Promise<PdfPage>;
  destroy: () => Promise<void>;
};

export type PdfEngine = { open: (data: Uint8Array) => Promise<PdfFile> };

function pageOf(page: PDFPageProxy): PdfPage {
  const { width, height } = page.getViewport({ scale: 1 });
  return {
    width,
    height,
    draw: (canvas, scale) => {
      const viewport = page.getViewport({ scale });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const task = page.render({ canvas, viewport });
      return {
        done: task.promise.catch(() => undefined),
        cancel: () => {
          task.cancel();
        },
      };
    },
  };
}

async function loadEngine(): Promise<PdfEngine> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).href;
  return {
    open: async (data) => {
      const loading = pdfjs.getDocument({ data, useWasm: false });
      const pdf = await loading.promise;
      return {
        pageCount: pdf.numPages,
        page: async (number) => pageOf(await pdf.getPage(number)),
        destroy: () => loading.destroy(),
      };
    },
  };
}

export const PDF_ENGINE = loadedCode(loadEngine, "PDF reader");
