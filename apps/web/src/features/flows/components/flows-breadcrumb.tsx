import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { Fragment } from "react";

type Crumb = { name: string; flowId: string | null };

type FlowsBreadcrumbProps = {
  through?: Crumb | null;
  here: string | null;
};

function Next() {
  return (
    <ChevronRight
      aria-hidden="true"
      className="size-3.5 shrink-0 text-muted-foreground/60"
    />
  );
}

export function FlowsBreadcrumb({
  through = null,
  here,
}: FlowsBreadcrumbProps) {
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5">
      <Link to="/flows" className="shrink-0 text-intro-muted hover:underline">
        Flows
      </Link>
      {through !== null && (
        <Fragment>
          <Next />
          {through.flowId === null ? (
            <span className="truncate text-intro-muted">{through.name}</span>
          ) : (
            <Link
              to="/flows/$flowId"
              params={{ flowId: through.flowId }}
              className="truncate text-intro-muted hover:underline"
            >
              {through.name}
            </Link>
          )}
        </Fragment>
      )}
      {here !== null && (
        <Fragment>
          <Next />
          <span className="truncate text-item-title">{here}</span>
        </Fragment>
      )}
    </nav>
  );
}
