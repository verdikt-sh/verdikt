import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Kbd } from "~/components/ui/kbd";

export type BackToList = { pick: string; repo: string };

export function LaunchBreadcrumb({
  back,
  children,
}: {
  back: BackToList;
  children: ReactNode;
}) {
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5">
      <Link
        to="/new-task"
        search={back}
        className="shrink-0 text-intro-muted hover:underline"
      >
        New task
      </Link>
      <ChevronRight
        aria-hidden="true"
        className="size-3.5 shrink-0 text-muted-foreground/60"
      />
      <span aria-current="page" className="truncate text-item-title">
        {children}
      </span>
    </nav>
  );
}

export function FillHeader({
  title,
  back,
}: {
  title: string;
  back: BackToList;
}) {
  return (
    <div className="flex h-12 shrink-0 items-center justify-between gap-3 pt-1 pr-2 pl-4">
      <p className="truncate text-section-title">{title}</p>
      <Button variant="ghost-muted" size="sm" asChild>
        <Link to="/new-task" search={back}>
          All flows
          <Kbd className="hidden @2xl/launch:inline-flex">esc</Kbd>
        </Link>
      </Button>
    </div>
  );
}
