import * as React from "react";

import { cn } from "~/lib/cn";

function Table({
  className,
  look = "list",
  ...props
}: React.ComponentProps<"table"> & { look?: "list" | "form" }) {
  return (
    <div
      data-slot="table-container"
      className="relative w-full overflow-x-auto"
    >
      <table
        data-slot="table"
        data-look={look}
        className={cn(
          "group/table w-full caption-bottom text-sm data-[look=form]:text-item",
          className,
        )}
        {...props}
      />
    </div>
  );
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("[&_tr]:border-b", className)}
      {...props}
    />
  );
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  );
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b transition-colors hover:bg-muted/50 has-aria-expanded:bg-muted/50 data-[state=selected]:bg-muted group-data-[look=form]/table:hover:bg-transparent",
        className,
      )}
      {...props}
    />
  );
}

function TableHead({
  className,
  pinned = false,
  ...props
}: React.ComponentProps<"th"> & { pinned?: boolean }) {
  return (
    <th
      data-slot="table-head"
      data-pinned={pinned || undefined}
      className={cn(
        "h-10 px-2 text-left align-middle font-medium whitespace-nowrap text-muted-foreground has-[[role=checkbox]]:pr-0 data-pinned:sticky data-pinned:left-0 data-pinned:bg-card",
        className,
      )}
      {...props}
    />
  );
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "p-2 align-middle whitespace-nowrap has-[[role=checkbox]]:pr-0",
        className,
      )}
      {...props}
    />
  );
}

export { Table, TableHeader, TableBody, TableHead, TableRow, TableCell };
