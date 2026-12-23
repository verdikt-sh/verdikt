import * as React from "react";

import { cn } from "~/lib/cn";

function PickList({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      role="listbox"
      data-slot="pick-list"
      className={cn("flex flex-col p-1", className)}
      {...props}
    />
  );
}

function PickListLabel({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      role="presentation"
      data-slot="pick-list-label"
      className={cn("truncate px-2 pt-2 pb-1.5 text-detail-muted", className)}
      {...props}
    />
  );
}

function PickListOption({
  selected,
  icon,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "role"> & {
  selected: boolean;
  icon: React.ReactNode;
}) {
  const option = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (selected && typeof option.current?.scrollIntoView === "function") {
      option.current.scrollIntoView({ block: "nearest" });
    }
  }, [selected]);

  return (
    <div
      ref={option}
      role="option"
      tabIndex={-1}
      aria-selected={selected}
      data-slot="pick-list-option"
      className={cn(
        "flex h-13 shrink-0 cursor-pointer items-center gap-3 rounded-lg px-2 select-none aria-selected:bg-accent [&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:text-muted-foreground",
        className,
      )}
      {...props}
    >
      {icon}
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}

export { PickList, PickListLabel, PickListOption };
