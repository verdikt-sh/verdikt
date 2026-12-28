import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { PageSection } from "~/components/app-shell/page";
import { Button } from "~/components/ui/button";
import { NotSentRow } from "~/features/not-sent/components/not-sent-row";
import {
  firstNotSent,
  type NotSentGroup,
} from "~/features/not-sent/lib/not-sent-groups";
import { useFocusMovesOn } from "~/hooks/use-focus-moves-on";
import { formatCount } from "~/lib/number-format";

const SHOWN_AT_ONCE = 50;

type NotSentListProps = { groups: readonly NotSentGroup[] };

function focusIn(row: Element | undefined): void {
  row?.querySelector<HTMLElement>("button, a[href]")?.focus();
}

function useFocusStaysIn() {
  const list = useRef<HTMLDivElement>(null);
  const focused = useRef<{ element: Element; row: number } | null>(null);
  const rows = (): Element[] => [
    ...(list.current?.querySelectorAll("li") ?? []),
  ];
  useLayoutEffect(() => {
    if (focused.current?.element.isConnected === false) {
      const { row } = focused.current;
      focused.current = null;
      if (document.activeElement === document.body) {
        const left = rows();
        focusIn(left[Math.min(row, left.length - 1)]);
      }
    }
  });
  return {
    list,
    focusRow: (row: number) => {
      focusIn(rows()[row]);
    },
    onFocus: ({ target }: React.FocusEvent) => {
      const row = rows().findIndex((each) => each.contains(target));
      focused.current = row === -1 ? null : { element: target, row };
    },
  };
}

function mainOf(list: HTMLElement): HTMLElement | null {
  return list.closest("main");
}

export function NotSentList({ groups }: NotSentListProps) {
  const [most, setMost] = useState(SHOWN_AT_ONCE);
  const { list, focusRow, onFocus } = useFocusStaysIn();
  const { near } = useFocusMovesOn(mainOf);
  const count = groups.reduce((sum, { items }) => sum + items.length, 0);
  return (
    <div ref={near}>
      <div ref={list} onFocus={onFocus} className="space-y-9">
        {firstNotSent(groups, most).map(({ key, title, items }) => (
          <PageSection key={key} look="ruled" title={title} titleRole="group">
            <ul aria-label={title} className="divide-y divide-border/60">
              {items.map((item) => (
                <NotSentRow key={item.id} item={item} />
              ))}
            </ul>
          </PageSection>
        ))}
      </div>
      {most < count && (
        <div className="flex items-center justify-between gap-4 py-2">
          <span className="text-item-detail-muted tabular-nums">
            {formatCount(most)} of {formatCount(count)} shown
          </span>
          <Button
            variant="ghost-muted"
            size="sm"
            onClick={() => {
              flushSync(() => {
                setMost(most + SHOWN_AT_ONCE);
              });
              focusRow(most);
            }}
          >
            Show more
          </Button>
        </div>
      )}
    </div>
  );
}
