import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { useFlowGroups } from "~/api/flow.queries";
import { useToolGroups } from "~/api/tool.queries";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { formatCount } from "~/lib/number-format";
import { listedToolsOf } from "~/lib/tool-ref";

const PAGES = [
  { tab: "flows", label: "Flows", to: "/flows" },
  { tab: "tools", label: "Tools", to: "/flows/tools" },
] as const;

type FlowsTab = (typeof PAGES)[number]["tab"];

export function FlowsTabs({
  shown,
  children,
}: {
  shown: FlowsTab;
  children: ReactNode;
}) {
  const flows = useFlowGroups().groups;
  const tools = useToolGroups().groups;
  const counts: Record<FlowsTab, number | null> = {
    flows:
      flows?.reduce((total, group) => total + group.flows.length, 0) ?? null,
    tools: tools === null ? null : listedToolsOf(tools).length,
  };
  return (
    <Tabs value={shown} activationMode="manual" className="min-h-0 flex-1">
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="shrink-0 border-b px-4">
          <TabsList variant="line" aria-label="Flows and tools">
            {PAGES.map(({ tab, label, to }) => (
              <TabsTrigger key={tab} value={tab} asChild>
                <Link
                  to={to}
                  onKeyDown={(event) => {
                    if (event.key !== " ") return;
                    event.preventDefault();
                    event.currentTarget.click();
                  }}
                >
                  {label}{" "}
                  {counts[tab] !== null && (
                    <span className="text-count-muted">
                      {formatCount(counts[tab])}
                    </span>
                  )}
                </Link>
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent
          value={shown}
          tabIndex={-1}
          className="flex min-h-0 flex-col"
        >
          {children}
        </TabsContent>
      </div>
    </Tabs>
  );
}
