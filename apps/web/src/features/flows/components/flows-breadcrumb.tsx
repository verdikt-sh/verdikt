import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";

export function FlowsBreadcrumb({ name }: { name: string | null }) {
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5">
      <Link to="/flows" className="shrink-0 text-intro-muted hover:underline">
        Flows
      </Link>
      {name !== null && (
        <>
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 shrink-0 text-muted-foreground/60"
          />
          <span className="truncate text-item-title">{name}</span>
        </>
      )}
    </nav>
  );
}
