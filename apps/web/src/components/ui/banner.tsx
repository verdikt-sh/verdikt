import { cva } from "class-variance-authority";
import { ArrowUpRight, LoaderCircle } from "lucide-react";
import * as React from "react";

import { Button } from "~/components/ui/button";
import { cn } from "~/lib/cn";

type BannerTone = "muted" | "destructive" | "warning";

type BannerFit = "line" | "wrap";

type BannerEdge = "top" | "bottom" | "around";

type BannerAction = {
  label: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  external?: boolean;
  busy?: boolean;
  outlined?: boolean;
} & (
  | {
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
      link?: never;
    }
  | {
      link: (label: React.ReactNode) => React.ReactElement;
      onClick?: never;
      disabled?: never;
      busy?: never;
    }
  | { disabled: true; onClick?: never; link?: never }
);

type BannerProps = {
  tone: BannerTone;
  fit?: BannerFit;
  role?: "status" | "alert";
  edge?: BannerEdge;
  icon: React.ReactNode;
  title: string;
  note?: string;
  detail?: string | undefined;
  aside?: React.ReactNode;
  actions?: BannerAction[];
};

const bannerVariants = cva(
  "flex shrink-0 px-4 text-row [&>svg]:shrink-0 [&>svg:not([class*='size-'])]:size-4",
  {
    variants: {
      tone: {
        muted: "",
        destructive: "border-destructive/25 bg-destructive/8",
        warning: "border-warning/25 bg-warning/8",
      },
      edge: {
        top: "items-center gap-2.5 border-b",
        bottom: "items-center gap-3 border-t",
        around:
          "items-start gap-3 rounded-lg border py-2.5 *:data-[slot=warning-dot]:mt-1.5",
      },
      fit: {
        line: "",
        wrap: "@container flex-wrap py-1.5",
      },
    },
    compoundVariants: [
      { tone: "muted", edge: "top", className: "bg-muted/60" },
      { tone: "muted", edge: "bottom", className: "bg-muted/40" },
      { edge: "top", fit: "line", className: "h-header-row" },
      { edge: "top", fit: "wrap", className: "min-h-header-row" },
      { edge: "bottom", fit: "line", className: "h-11" },
      { edge: "bottom", fit: "wrap", className: "min-h-11" },
    ],
  },
);

const textVariants = cva("min-w-0 flex-1", {
  variants: { fit: { line: "truncate", wrap: "basis-48" } },
});

const actionsVariants = cva("flex items-center gap-1.5", {
  variants: { fit: { line: "shrink-0", wrap: "max-w-full flex-wrap" } },
});

const detailVariants = cva("text-muted-foreground", {
  variants: {
    fit: { line: "", wrap: "" },
    edge: { top: "", bottom: "", around: "block" },
  },
  compoundVariants: [
    {
      edge: ["top", "bottom"],
      fit: "wrap",
      className: "hidden @min-[720px]:inline",
    },
  ],
});

const buttonVariants = cva("", {
  variants: {
    edge: { top: "", bottom: "", around: "bg-background" },
    fit: { line: "", wrap: "" },
    outlined: { true: "", false: "" },
  },
  compoundVariants: [
    { edge: "top", fit: "line", className: "leading-compact" },
    { edge: "top", fit: "wrap", className: "leading-4.5" },
    { edge: "top", outlined: true, className: "bg-background" },
  ],
});

const ACTION_SIZE = { top: "xs", bottom: "sm", around: "sm" } as const;

const titleVariants = cva("", {
  variants: {
    tone: {
      muted: "text-muted-foreground",
      destructive: "font-medium",
      warning: "font-medium",
    },
  },
});

function BannerButton({
  action,
  edge,
  fit,
  outlined,
}: {
  action: BannerAction;
  edge: BannerEdge;
  fit: BannerFit;
  outlined: boolean;
}) {
  const busy = action.busy === true;
  const look = {
    size: ACTION_SIZE[edge],
    variant: outlined ? ("outline" as const) : ("ghost" as const),
    className: buttonVariants({ edge, fit, outlined }),
  };
  if (action.link !== undefined) {
    return (
      <Button asChild {...look}>
        {action.link(
          <>
            {action.icon}
            {action.label}
          </>,
        )}
      </Button>
    );
  }
  return (
    <Button
      {...look}
      disabled={action.disabled === true || busy}
      aria-busy={busy ? true : undefined}
      onClick={action.onClick}
    >
      {busy && (
        <LoaderCircle
          aria-hidden="true"
          data-icon="inline-start"
          className="animate-spin motion-reduce:animate-pulse!"
        />
      )}
      {action.icon}
      <span className="max-w-60 truncate">{action.label}</span>
      {action.external === true && <ArrowUpRight aria-hidden="true" />}
    </Button>
  );
}

function Banner({
  tone,
  fit = "line",
  role,
  edge = "top",
  icon,
  title,
  note,
  detail,
  aside,
  actions = [],
}: BannerProps) {
  const textFit = edge === "around" ? "wrap" : fit;
  const plain = detail === undefined && note === undefined;
  const content = (
    <>
      <p
        className={cn(
          textVariants({ fit: textFit }),
          plain && titleVariants({ tone }),
        )}
      >
        {plain ? (
          title
        ) : (
          <>
            <span className={titleVariants({ tone })}>{title}</span>{" "}
            {note === undefined ? null : `${note} `}
            {detail === undefined ? null : (
              <span className={detailVariants({ fit, edge })}>{detail}</span>
            )}
          </>
        )}
      </p>
      {aside}
      {actions.length > 0 && (
        <div className={actionsVariants({ fit: textFit })}>
          {actions.map((action, index) => (
            <BannerButton
              key={action.label}
              action={action}
              edge={edge}
              fit={fit}
              outlined={action.outlined ?? index === 0}
            />
          ))}
        </div>
      )}
    </>
  );
  return (
    <div
      data-slot="banner"
      data-tone={tone}
      data-fit={fit}
      data-edge={edge}
      role={role}
      className={bannerVariants({ tone, edge, fit })}
    >
      {icon}
      {edge === "around" ? (
        <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-3 gap-y-2">
          {content}
        </div>
      ) : (
        content
      )}
    </div>
  );
}

export { Banner, type BannerAction, bannerVariants };
