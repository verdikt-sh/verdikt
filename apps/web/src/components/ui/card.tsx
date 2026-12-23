import * as React from "react";

import { cn } from "~/lib/cn";

function Card({
  className,
  size = "default",
  tone = "default",
  edge,
  lift = "flat",
  ...props
}: React.ComponentProps<"div"> & {
  size?: "default" | "sm" | "list" | "snippet" | "figure" | "tile" | "panel";
  tone?: "default" | "warning" | "info" | "destructive" | "code";
  edge?: "ring" | "border" | "dashed";
  lift?: "flat" | "raised" | "hover";
}) {
  const drawnEdge = edge ?? (tone === "code" ? "border" : "ring");
  return (
    <div
      data-slot="card"
      data-size={size}
      data-tone={tone}
      data-edge={drawnEdge}
      data-lift={lift}
      className={cn(
        "group/card data-[edge=border]:border data-[edge=border]:ring-0 data-[edge=dashed]:divide-y data-[edge=dashed]:divide-dashed data-[edge=dashed]:border data-[edge=dashed]:border-dashed data-[edge=dashed]:bg-transparent data-[edge=dashed]:ring-0 data-[tone=code]:bg-code data-[tone=warning]:border-warning/30 data-[tone=warning]:bg-warning/8 data-[tone=warning]:ring-warning/30 data-[tone=info]:border-info/25 data-[tone=info]:bg-info/6 data-[tone=destructive]:border-destructive/30 data-[tone=destructive]:bg-destructive/5 data-[tone=destructive]:ring-destructive/30 data-[lift=raised]:shadow-md data-[lift=raised]:ring-foreground/15 data-[lift=hover]:shadow-xs data-[lift=hover]:hover:border-foreground/20 data-[lift=hover]:hover:shadow-sm flex flex-col gap-(--card-spacing) overflow-hidden rounded-xl bg-card py-(--card-spacing) text-sm text-card-foreground ring-1 ring-foreground/10 [--card-spacing:--spacing(4)] has-data-[slot=card-footer]:pb-0 has-[>img:first-child]:pt-0 data-[size=sm]:[--card-spacing:--spacing(3)] data-[size=sm]:has-data-[slot=card-footer]:pb-0 data-[size=list]:divide-y data-[size=list]:rounded-lg data-[size=list]:[--card-spacing:0] data-[size=snippet]:rounded-md data-[size=snippet]:[--card-spacing:0] data-[size=figure]:rounded-[10px] data-[size=figure]:[--card-spacing:0] data-[size=panel]:[--card-spacing:0] data-[size=tile]:gap-1 data-[size=tile]:rounded-lg data-[size=tile]:px-3 data-[size=tile]:py-2.5 *:[img:first-child]:rounded-t-xl *:[img:last-child]:rounded-b-xl",
        className,
      )}
      {...props}
    />
  );
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        "group/card-header @container/card-header grid auto-rows-min items-start gap-1 rounded-t-xl px-(--card-spacing) has-data-[slot=card-action]:grid-cols-[1fr_auto] has-data-[slot=card-description]:grid-rows-[auto_auto] [.border-b]:pb-(--card-spacing)",
        className,
      )}
      {...props}
    />
  );
}

function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-title"
      className={cn(
        "font-heading text-base/snug font-medium group-data-[size=sm]/card:text-sm",
        className,
      )}
      {...props}
    />
  );
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

function CardAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-action"
      className={cn(
        "col-start-2 row-span-2 row-start-1 self-start justify-self-end",
        className,
      )}
      {...props}
    />
  );
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-content"
      className={cn("px-(--card-spacing)", className)}
      {...props}
    />
  );
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn(
        "flex items-center rounded-b-xl border-t bg-muted/50 p-(--card-spacing)",
        className,
      )}
      {...props}
    />
  );
}

export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
};
