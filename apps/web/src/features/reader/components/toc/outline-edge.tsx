import { useEffect, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import {
  OutlineList,
  type TableOfContents,
} from "~/features/reader/components/toc/outline-list";

const OPEN_DELAY = 150;
const CLOSE_DELAY = 250;

const MARKS_LOOK = {
  variant: "ghost",
  size: "inline",
  className:
    "absolute top-13.5 left-0 max-h-[calc(100%-4.5rem)] flex-col items-start",
} as const;

const ZONE_LOOK = {
  variant: "edge-zone",
  size: "edge-zone",
  className: "absolute inset-y-0 left-0",
} as const;

type OutlineEdgeProps = TableOfContents & { marks: boolean };

export function textGutter(marks: boolean): string {
  return marks ? "px-11" : "px-6";
}

function Marks({
  entries,
  active,
}: Pick<TableOfContents, "entries" | "active">) {
  return (
    <span className="flex min-h-0 w-toc-rail flex-col py-2 pl-3">
      {entries.map((entry) => (
        <span
          key={entry.anchor}
          className="flex h-2.25 min-h-0 shrink items-center"
        >
          <span
            data-level={entry.level}
            data-current={entry.anchor === active ? "" : undefined}
            className="h-[1.5px] w-3.5 rounded-full bg-foreground/20 data-current:bg-foreground data-[level=3]:w-2"
          />
        </span>
      ))}
    </span>
  );
}

export function OutlineEdge({ marks, ...contents }: OutlineEdgeProps) {
  const [open, setOpen] = useState(false);
  const timer = useRef(0);
  const touched = useRef(false);
  const fromKeyboard = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);

  const setOpenAfter = (next: boolean, delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setOpen(next);
    }, delay);
  };

  const setOpenNow = (next: boolean) => {
    window.clearTimeout(timer.current);
    setOpen(next);
  };

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
    },
    [],
  );

  return (
    <div
      role="presentation"
      className="absolute inset-y-0 left-0 z-30"
      onPointerEnter={(event) => {
        if (event.pointerType === "touch") return;
        fromKeyboard.current = false;
        if (open) window.clearTimeout(timer.current);
        else setOpenAfter(true, OPEN_DELAY);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "touch") return;
        if (open) setOpenAfter(false, CLOSE_DELAY);
        else window.clearTimeout(timer.current);
      }}
      onBlur={(event) => {
        if (!fromKeyboard.current) return;
        if (event.currentTarget.contains(event.relatedTarget)) return;
        setOpenNow(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        setOpenNow(false);
        trigger.current?.focus();
      }}
    >
      <Button
        ref={trigger}
        {...(marks ? MARKS_LOOK : ZONE_LOOK)}
        aria-label="Table of contents"
        aria-expanded={open}
        onPointerDown={(event) => {
          touched.current = event.pointerType === "touch";
        }}
        onClick={(event) => {
          fromKeyboard.current = event.detail === 0;
          const toggles = fromKeyboard.current || touched.current;
          touched.current = false;
          setOpenNow(toggles ? !open : true);
        }}
      >
        {marks ? <Marks {...contents} /> : null}
      </Button>
      {open ? (
        <div className="absolute top-10 left-2 w-toc-popover">
          <Card size="sm">
            <div className="max-h-[min(70vh,560px)] overflow-y-auto px-3.5">
              <OutlineList {...contents} />
            </div>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
