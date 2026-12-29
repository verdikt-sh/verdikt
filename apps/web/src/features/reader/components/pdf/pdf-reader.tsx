import { useEffect, useRef, useState } from "react";

import { FileNotShown } from "~/features/reader/components/panel/file-not-shown";
import type {
  PdfEngine,
  PdfFile,
  PdfPage,
} from "~/features/reader/components/pdf/pdf-engine";

type PdfReaderProps = { engine: PdfEngine; file: Blob; name: string };

type Opened =
  | { state: "opening" }
  | { state: "open"; pdf: PdfFile; first: PdfPage }
  | { state: "failed" };

type Frame = { observer: IntersectionObserver; width: number };

type PageProps = {
  pdf: PdfFile;
  number: number;
  first: PdfPage;
  width: number;
  observer: IntersectionObserver | null;
};

const MAX_CANVAS_PIXELS = 16_777_216;
const PAGE_GAP = 16;
const AHEAD = "100% 0px";

function drawScale(page: PdfPage, width: number): number {
  const wanted = (width / page.width) * window.devicePixelRatio;
  const cap = Math.sqrt(MAX_CANVAS_PIXELS / (page.width * page.height));
  return Math.min(wanted, cap);
}

function PdfPageView({ pdf, number, first, width, observer }: PageProps) {
  const holder = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [page, setPage] = useState<PdfPage | null>(null);

  useEffect(() => {
    const target = holder.current;
    if (observer === null || target === null) return;
    const seen = (event: Event) => {
      if (event instanceof CustomEvent) setVisible(event.detail === true);
    };
    target.addEventListener("pdf-page-seen", seen);
    observer.observe(target);
    return () => {
      observer.unobserve(target);
      target.removeEventListener("pdf-page-seen", seen);
    };
  }, [observer]);

  useEffect(() => {
    if (!visible || page !== null) return;
    let live = true;
    void pdf.page(number).then((loaded) => {
      if (live) setPage(loaded);
    });
    return () => {
      live = false;
    };
  }, [visible, page, pdf, number]);

  useEffect(() => {
    if (!visible || page === null || canvas.current === null || width <= 0) {
      return;
    }
    const drawing = page.draw(canvas.current, drawScale(page, width));
    return () => {
      drawing.cancel();
    };
  }, [visible, page, width]);

  const shape = page ?? first;
  return (
    <div
      ref={holder}
      role="img"
      aria-label={`Page ${number} of ${pdf.pageCount}`}
      style={{ "--page-ratio": `${shape.width} / ${shape.height}` }}
      className="aspect-(--page-ratio) w-full shrink-0 bg-card shadow-sm"
    >
      {visible && <canvas ref={canvas} className="size-full" />}
    </div>
  );
}

function usePdf(engine: PdfEngine, file: Blob): Opened {
  const [opened, setOpened] = useState<Opened>({ state: "opening" });
  useEffect(() => {
    let open: PdfFile | null = null;
    let live = true;
    void file
      .arrayBuffer()
      .then((buffer) => engine.open(new Uint8Array(buffer)))
      .then(async (pdf) => {
        if (!live) {
          await pdf.destroy();
          return;
        }
        open = pdf;
        const first = await pdf.page(1);
        if (live) setOpened({ state: "open", pdf, first });
      })
      .catch(() => {
        if (live) setOpened({ state: "failed" });
      });
    return () => {
      live = false;
      void open?.destroy();
    };
  }, [engine, file]);
  return opened;
}

export function PdfReader({ engine, file, name }: PdfReaderProps) {
  const opened = usePdf(engine, file);
  const [frame, setFrame] = useState<Frame | null>(null);

  const watch = (box: HTMLDivElement) => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          entry.target.dispatchEvent(
            new CustomEvent("pdf-page-seen", { detail: entry.isIntersecting }),
          );
        }
      },
      { root: box, rootMargin: AHEAD },
    );
    const measure = () => {
      setFrame({ observer, width: box.clientWidth - 2 * PAGE_GAP });
    };
    measure();
    const resized =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(measure);
    resized?.observe(box);
    return () => {
      observer.disconnect();
      resized?.disconnect();
    };
  };

  if (opened.state === "failed") {
    return <FileNotShown name={name} why="READER.PDF_NOT_READ" />;
  }
  return (
    <div
      ref={watch}
      role="region"
      aria-label={name}
      tabIndex={0}
      data-slot="drawn-document"
      className="flex min-h-0 flex-1 flex-col items-center gap-4 overflow-y-auto bg-muted/40 p-4 outline-none"
    >
      {opened.state === "open" &&
        Array.from({ length: opened.pdf.pageCount }, (_, index) => (
          <PdfPageView
            key={index}
            pdf={opened.pdf}
            number={index + 1}
            first={opened.first}
            width={frame?.width ?? 0}
            observer={frame?.observer ?? null}
          />
        ))}
    </div>
  );
}
