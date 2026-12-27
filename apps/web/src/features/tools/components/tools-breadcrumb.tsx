import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";

import { type ListedTool, toolSearchOf } from "~/lib/tool-ref";

function Next() {
  return (
    <ChevronRight
      aria-hidden="true"
      className="size-3.5 shrink-0 text-muted-foreground/60"
    />
  );
}

export function ToolsBreadcrumb({
  through = null,
  here,
}: {
  through?: ListedTool | null;
  here: string;
}) {
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5">
      <Link to="/flows" className="shrink-0 text-intro-muted hover:underline">
        Flows
      </Link>
      <Next />
      <Link
        to="/flows/tools"
        className="shrink-0 text-intro-muted hover:underline"
      >
        Tools
      </Link>
      {through !== null && (
        <>
          <Next />
          <Link
            to="/flows/tools/$"
            params={{ _splat: through.tool.name }}
            search={toolSearchOf(through)}
            className="truncate text-intro-muted hover:underline"
          >
            {through.tool.name}
          </Link>
        </>
      )}
      <Next />
      <span className="truncate text-item-title">{here}</span>
    </nav>
  );
}
