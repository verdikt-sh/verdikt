import { Link } from "@tanstack/react-router";
import type { ReactNode, Ref } from "react";

import { Button } from "~/components/ui/button";
import { StoredSizeText } from "~/features/settings/components/storage/stored-size-text";
import { type KindRow, KIND_NAMES } from "~/features/settings/lib/device-kinds";
import type { SizeShown } from "~/features/settings/lib/storage-view";
import { cn } from "~/lib/cn";
import { DEFAULT_SCOPE } from "~/lib/storage-search";

type KindLineProps = {
  nameRef: Ref<HTMLAnchorElement>;
  kind: KindRow["kind"];
  detail: string;
  scope: string;
  size: SizeShown;
  notes?: ReactNode;
  children: ReactNode;
};

export function KindLine({
  nameRef,
  kind,
  detail,
  scope,
  size,
  notes,
  children,
}: KindLineProps) {
  const name = KIND_NAMES[kind];
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-x-5 gap-y-2 py-2">
      <div className="min-w-0 flex-[1_1_12rem]">
        <div className="text-item">
          <Button asChild variant="inline-link" size="inline">
            <Link
              ref={nameRef}
              to="/settings/storage/browse"
              search={{ q: name, scope }}
              className="-ml-px text-left whitespace-normal"
            >
              {name}
            </Link>
          </Button>
        </div>
        <p className="mt-0.5 text-item-detail-muted">{detail}</p>
        {notes}
      </div>
      <div className="w-15.5 shrink-0 text-right text-item">
        <StoredSizeText size={size} />
      </div>
      <div
        className={cn(
          "flex min-w-0 shrink-0 justify-end",
          scope === DEFAULT_SCOPE ? "min-[820px]:w-56" : "min-[820px]:w-70",
        )}
      >
        {children}
      </div>
    </div>
  );
}
