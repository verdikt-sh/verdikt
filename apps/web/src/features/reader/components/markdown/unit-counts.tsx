import { MessageSquare } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "~/components/ui/button";
import type { UnitKind } from "~/features/reader/lib/anchor/quote-anchor";
import { unitRootsOf } from "~/features/reader/lib/anchor/unit-roots";
import type { UnitCount } from "~/features/reader/lib/anchor/unit-threads";

type UnitCountsProps = {
  element: HTMLElement | null;
  counts: readonly UnitCount[];
  onToggle: (unit: number) => void;
};

const SLOTTED: ReadonlySet<UnitKind> = new Set(["code", "change"]);

function targetOf({
  element,
  unit,
  kind,
}: {
  element: HTMLElement;
  unit: number;
  kind: UnitKind;
}): { parent: Element; before: Element | null } | null {
  const slot = SLOTTED.has(kind)
    ? element.querySelector("[data-comment-slot]")
    : null;
  if (slot !== null) return { parent: slot, before: null };
  const root = unitRootsOf(element)[unit];
  if (root === undefined) return null;
  return {
    parent: root,
    before: root.querySelector(
      ":scope > [data-comment-host], :scope > ul, :scope > ol",
    ),
  };
}

function labelOf({ count, unread }: UnitCount): string {
  const label = `${count} ${count === 1 ? "comment" : "comments"} on this passage`;
  return unread ? `${label}, unread` : label;
}

function UnitCounter({
  element,
  count,
  onToggle,
}: {
  element: HTMLElement | null;
  count: UnitCount;
  onToggle: (unit: number) => void;
}) {
  const [holder] = useState(() => {
    const span = document.createElement("span");
    span.dataset.findSkip = "";
    span.dataset.commentCount = "";
    return span;
  });

  const { unit, kind } = count;

  useLayoutEffect(() => {
    if (element === null) return;
    const target = targetOf({ element, unit, kind });
    if (target === null) return;
    target.parent.insertBefore(holder, target.before);
    return () => {
      holder.remove();
    };
  }, [element, holder, unit, kind]);

  const variant = count.unread ? "unread" : "ghost-muted";
  return createPortal(
    <Button
      variant={variant}
      size="xs"
      className="ml-1 h-5 align-text-bottom"
      data-unread={count.unread || undefined}
      aria-label={labelOf(count)}
      aria-expanded={count.open}
      onClick={() => {
        onToggle(count.unit);
      }}
    >
      <MessageSquare aria-hidden="true" />
      {count.count}
    </Button>,
    holder,
  );
}

export function UnitCounts({ element, counts, onToggle }: UnitCountsProps) {
  return counts.map((count) => (
    <UnitCounter
      key={count.unit}
      element={element}
      count={count}
      onToggle={onToggle}
    />
  ));
}
