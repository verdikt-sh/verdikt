import { Link } from "@tanstack/react-router";

import { cn } from "~/lib/cn";

type Automation = { id: string; name: string };

type AutomationsBreadcrumbProps = {
  here: string;
  automation?: Automation | null;
};

const LINK =
  "truncate rounded-sm text-intro-muted outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50";

function Separator() {
  return (
    <span
      aria-hidden="true"
      className="text-intro-muted text-muted-foreground/50 max-md:sr-only"
    >
      /
    </span>
  );
}

export function AutomationCrumbs({
  automation: { id, name },
  below = false,
}: {
  automation: Automation;
  below?: boolean;
}) {
  return (
    <>
      <Link to="/automations" className={cn(LINK, "shrink-0 max-md:sr-only")}>
        Automations
      </Link>
      <Separator />
      <Link
        to="/automations/$automationId"
        params={{ automationId: id }}
        className={cn(LINK, below && "min-w-0 max-md:sr-only")}
      >
        {name}
      </Link>
      <Separator />
    </>
  );
}

export function AutomationsBreadcrumb({
  here,
  automation = null,
}: AutomationsBreadcrumbProps) {
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5">
      {automation === null ? (
        <>
          <Link to="/automations" className={cn(LINK, "md:shrink-0")}>
            Automations
          </Link>
          <Separator />
        </>
      ) : (
        <AutomationCrumbs automation={automation} />
      )}
      <span title={here} className="truncate text-item-title max-md:sr-only">
        {here}
      </span>
    </nav>
  );
}
