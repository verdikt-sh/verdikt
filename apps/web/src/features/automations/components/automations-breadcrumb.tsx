import { Link } from "@tanstack/react-router";

type AutomationsBreadcrumbProps = { here: string };

export function AutomationsBreadcrumb({ here }: AutomationsBreadcrumbProps) {
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5">
      <Link
        to="/automations"
        className="truncate rounded-sm md:shrink-0 text-intro-muted outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        Automations
      </Link>
      <span
        aria-hidden="true"
        className="text-intro-muted text-muted-foreground/50 max-md:sr-only"
      >
        /
      </span>
      <span className="truncate text-item-title max-md:sr-only">{here}</span>
    </nav>
  );
}
