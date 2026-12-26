import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import {
  type Theme,
  ThemeScope,
} from "~/features/settings/components/theme-scope";
import { cn } from "~/lib/cn";

const TASKS = [
  { title: "Fix the login redirect", dot: "bg-warning" },
  { title: "Speed up the search", dot: "bg-info" },
  { title: "Write the release notes", dot: "bg-success" },
  { title: "Upgrade the database", dot: "bg-muted-foreground/50" },
];

function SampleSidebar() {
  return (
    <div className="hidden w-44 shrink-0 flex-col border-r border-sidebar-border bg-sidebar p-2 pt-9 text-sidebar-foreground sm:flex">
      <div className="px-2 pb-1 text-menu-label-muted">Tasks</div>
      {TASKS.map(({ title, dot }, index) => (
        <div
          key={title}
          className={cn(
            "flex h-7 items-center gap-2 rounded-md px-2 text-item",
            index === 0 && "bg-sidebar-accent font-medium",
          )}
        >
          <span className={cn("size-1.5 shrink-0 rounded-full", dot)} />
          <span className="truncate">{title}</span>
        </div>
      ))}
    </div>
  );
}

function SampleCode() {
  return (
    <Card size="snippet" tone="code" className="shrink-0">
      <div className="font-mono text-command leading-6 whitespace-nowrap text-code-foreground">
        <div className="border-b px-3 text-muted-foreground">src/login.ts</div>
        <div className="px-3 text-syntax-comment">
          {"// back to where the user was"}
        </div>
        <div className="bg-diff-removed-line px-3">
          - <span className="text-syntax-function">redirect</span>(
          <span className="text-syntax-string">&quot;/&quot;</span>)
        </div>
        <div className="bg-diff-added-line px-3">
          + <span className="text-syntax-keyword">await</span>{" "}
          <span className="text-syntax-function">redirect</span>(from ??{" "}
          <span className="text-syntax-string">&quot;/&quot;</span>)
        </div>
      </div>
    </Card>
  );
}

export function ThemeSample({ theme }: { theme: Theme }) {
  return (
    <ThemeScope theme={theme}>
      <Card inert size="panel" edge="border" className="h-65 flex-row">
        <SampleSidebar />
        <div className="flex min-w-0 flex-1 flex-col bg-background text-foreground">
          <div className="flex h-9 shrink-0 items-center border-b px-4 text-item-title">
            Fix the login redirect
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 py-3">
            <p className="line-clamp-2 text-body text-prose-foreground">
              The redirect lost its query. I keep it, and I cover it with a
              test.
            </p>
            <SampleCode />
            <div className="mt-auto flex shrink-0 justify-end gap-2">
              <Button size="sm" variant="outline">
                Comment
              </Button>
              <Button size="sm">Approve</Button>
            </div>
          </div>
        </div>
      </Card>
    </ThemeScope>
  );
}
