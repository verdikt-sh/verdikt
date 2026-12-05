import type { FlowGroup as Group } from "@repo/sdk";

import { PageSection } from "~/components/app-shell/page";
import { FlowRow } from "~/features/flows/components/flow-row";

export function FlowGroup({ group }: { group: Group }) {
  return (
    <div className="px-4 pt-4">
      <PageSection
        title={group.label}
        description={<span className="font-mono">{group.path}</span>}
      >
        <ul aria-label={group.label} className="-mx-4">
          {group.flows.map((flow) => (
            <FlowRow key={flow.id} flow={flow} />
          ))}
        </ul>
      </PageSection>
    </div>
  );
}
