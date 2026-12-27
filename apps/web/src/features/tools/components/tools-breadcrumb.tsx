import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";

function Next() {
  return (
    <ChevronRight
      aria-hidden="true"
      className="size-3.5 shrink-0 text-muted-foreground/60"
    />
  );
}

export function ToolsBreadcrumb({ here }: { here: string }) {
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
      <Next />
      <span className="truncate text-item-title">{here}</span>
    </nav>
  );
}
