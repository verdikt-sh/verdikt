import type { ReactNode } from "react";

import { HeaderPortal } from "~/components/app-shell/header-slot";
import { PageHeader } from "~/components/app-shell/page";
import { Card } from "~/components/ui/card";
import { cn } from "~/lib/cn";

const TITLE = "What are we working on?";

const SPLITS = {
  list: "@sm/launch:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @3xl/launch:grid-cols-[19rem_minmax(0,1fr)]",
  form: "@sm/launch:grid-cols-[minmax(0,9fr)_minmax(0,11fr)]",
  prompt:
    "@sm/launch:grid-cols-[minmax(0,9fr)_minmax(0,11fr)] @2xl/launch:grid-cols-[minmax(0,63fr)_minmax(0,37fr)]",
} as const;

type LaunchFrameProps = {
  breadcrumb: ReactNode;
  intro: string;
  split: keyof typeof SPLITS;
  children: ReactNode;
};

type LaunchPaneProps = {
  label: string;
  header: ReactNode;
  children: ReactNode;
  footer: ReactNode;
};

export function LaunchFrame({
  breadcrumb,
  intro,
  split,
  children,
}: LaunchFrameProps) {
  return (
    <main className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden p-4 sm:px-8">
      <HeaderPortal slot="title">{breadcrumb}</HeaderPortal>
      <div className="shrink-0 text-center">
        <PageHeader scale="prompt" title={TITLE} description={intro} />
      </div>
      <Card
        size="panel"
        edge="border"
        className="@container/launch h-114 min-h-0 w-full max-w-239 shrink"
      >
        <div
          className={cn(
            "grid min-h-0 flex-1 grid-rows-2 divide-y @sm/launch:grid-rows-1 @sm/launch:divide-x @sm/launch:divide-y-0",
            SPLITS[split],
          )}
        >
          {children}
        </div>
      </Card>
    </main>
  );
}

export function LaunchPane({
  label,
  header,
  children,
  footer,
}: LaunchPaneProps) {
  return (
    <section aria-label={label} className="flex min-h-0 min-w-0 flex-col">
      {header}
      <div
        tabIndex={-1}
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto outline-none"
      >
        {children}
      </div>
      <div className="flex min-h-13 shrink-0 items-center justify-between gap-3 border-t px-4 py-2">
        {footer}
      </div>
    </section>
  );
}
