import { useId, useRef } from "react";

import { Input } from "~/components/ui/input";
import { useRenameField } from "~/hooks/use-rename-field";
import { cn } from "~/lib/cn";

type PageProps = {
  children: React.ReactNode;
  width?: "default" | "wide" | "settings";
  height?: "content" | "fill";
};

type PageTitleProps = {
  title: string;
  fieldLabel: string;
  maxLength: number;
  renaming: boolean;
  onRenamingChange: (renaming: boolean) => void;
  onRename: (title: string) => void;
};

type PageHeaderProps = {
  title: string;
  mark?: React.ReactNode;
  titleRef?: React.Ref<HTMLHeadingElement>;
  description?: React.ReactNode;
  action?: React.ReactNode;
  scale?: "page" | "view" | "welcome" | "blocking" | "prompt";
};

type PageSectionProps = {
  title: string;
  mark?: React.ReactNode;
  titleRole?: "label" | "group" | "heading";
  look?: "plain" | "ruled";
  titleRef?: React.Ref<HTMLHeadingElement>;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
};

const SECTION_TITLE_CLASSES = {
  label: "text-row font-medium",
  group: "text-group-title",
  heading: "text-section-title",
} as const;

const SECTION_CLASSES = {
  plain: { header: "items-baseline gap-x-2", title: "" },
  ruled: {
    header: "min-h-8 items-end gap-x-3 border-b pb-2",
    title: "outline-none",
  },
} as const;

const PAGE_CLASSES = {
  default: "max-w-160",
  wide: "max-w-270 pt-7",
  settings: "max-w-270",
} as const;

const PAGE_HEIGHT_CLASSES = {
  content: "",
  fill: "flex min-h-0 flex-1 flex-col",
} as const;

const HEADER_TITLE_CLASSES = {
  muted: "text-intro-muted",
  current: "text-item-title",
} as const;

const HEADER_CLASSES = {
  page: {
    header: "mb-6",
    title: "text-page-title",
    description: "mt-1 text-intro-muted",
  },
  view: {
    header: "",
    title: "text-view-title",
    description: "mt-1 text-intro-muted",
  },
  welcome: {
    header: "mb-7",
    title: "text-welcome-title",
    description: "mt-1.5 text-intro-muted",
  },
  blocking: {
    header: "mb-6",
    title: "text-welcome-title text-balance",
    description: "mt-1.5 text-body-muted",
  },
  prompt: {
    header: "mb-6",
    title: "text-prompt-title",
    description: "mt-1 text-prompt-intro-muted",
  },
} as const;

export function Page({
  children,
  width = "default",
  height = "content",
}: PageProps) {
  return (
    <div
      className={cn(
        "mx-auto w-full px-8 pb-16",
        PAGE_CLASSES[width],
        PAGE_HEIGHT_CLASSES[height],
      )}
    >
      {children}
    </div>
  );
}

export function PageTitle({
  title,
  fieldLabel,
  maxLength,
  renaming,
  onRenamingChange,
  onRename,
}: PageTitleProps) {
  const button = useRef<HTMLButtonElement>(null);
  const { ref, onBlur, onKeyDown } = useRenameField({
    renaming,
    onRename,
    onClose: () => {
      onRenamingChange(false);
    },
    owner: button,
  });

  if (renaming) {
    return (
      <Input
        ref={ref}
        variant="title"
        aria-label={fieldLabel}
        defaultValue={title}
        maxLength={maxLength}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
    );
  }
  return (
    <h1 className="-mx-1.5 text-view-title">
      <button
        ref={button}
        type="button"
        title="Click to rename"
        className="block w-full cursor-text rounded-md px-1.5 text-left outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50"
        onClick={() => {
          onRenamingChange(true);
        }}
      >
        {title}
      </button>
    </h1>
  );
}

export function PageHeader({
  title,
  mark,
  titleRef,
  description,
  action,
  scale = "page",
}: PageHeaderProps) {
  const classes = HEADER_CLASSES[scale];
  const heading = (
    <h1
      ref={titleRef}
      tabIndex={titleRef === undefined ? undefined : -1}
      className={cn(
        mark !== undefined && "min-w-0 truncate",
        classes.title,
        titleRef !== undefined && "outline-none",
      )}
    >
      {title}
    </h1>
  );
  const words = (
    <>
      {mark === undefined ? (
        heading
      ) : (
        <div className="flex items-center gap-2.5">
          {mark}
          {heading}
        </div>
      )}
      {description !== undefined && (
        <p className={classes.description}>{description}</p>
      )}
    </>
  );
  return action === undefined ? (
    <div className={classes.header}>{words}</div>
  ) : (
    <div
      className={cn(
        "flex flex-wrap items-start justify-between gap-x-4 gap-y-2",
        classes.header,
      )}
    >
      <div className="min-w-0 flex-[1_1_12rem]">{words}</div>
      {action}
    </div>
  );
}

export function HeaderTitle({
  children,
  tone = "muted",
}: {
  children: React.ReactNode;
  tone?: keyof typeof HEADER_TITLE_CLASSES;
}) {
  return (
    <h1 className={cn("min-w-0 shrink truncate", HEADER_TITLE_CLASSES[tone])}>
      {children}
    </h1>
  );
}

export function PageSection({
  title,
  mark,
  titleRole = "label",
  look = "plain",
  titleRef,
  description,
  action,
  children,
}: PageSectionProps) {
  const titleId = useId();
  const classes = SECTION_CLASSES[look];
  const heading = (
    <>
      <h2
        ref={titleRef}
        id={titleId}
        tabIndex={titleRef === undefined ? undefined : -1}
        className={cn(SECTION_TITLE_CLASSES[titleRole], classes.title)}
      >
        {title}
      </h2>
      {description !== undefined && (
        <span className="text-item-detail-muted">{description}</span>
      )}
    </>
  );
  return (
    <section aria-labelledby={titleId}>
      <div
        className={cn(
          "flex",
          classes.header,
          look === "plain" &&
            (action === undefined ? "mb-2 flex-wrap" : "mb-4"),
        )}
      >
        {look === "ruled" ? (
          <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3">
            {mark === undefined ? null : (
              <span className="-mr-1 self-center">{mark}</span>
            )}
            {heading}
          </div>
        ) : (
          heading
        )}
        {action !== undefined && (
          <div className="ml-auto flex h-0 shrink-0 items-center self-center">
            {action}
          </div>
        )}
      </div>
      {look === "ruled" ? (
        <div className="divide-y divide-border/60">{children}</div>
      ) : (
        children
      )}
    </section>
  );
}
