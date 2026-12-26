import { cva, type VariantProps } from "class-variance-authority";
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

const pickListLabelVariants = cva("truncate px-2", {
  variants: {
    variant: {
      default: "pt-2 pb-1.5 text-detail-muted",
      group: "pt-1.5 pb-1 text-note-muted leading-4 font-medium",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

function PickListLabel({
  className,
  variant,
  ...props
}: React.ComponentProps<"p"> & VariantProps<typeof pickListLabelVariants>) {
  return (
    <p
      role="presentation"
      data-slot="pick-list-label"
      className={cn(pickListLabelVariants({ variant }), className)}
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
