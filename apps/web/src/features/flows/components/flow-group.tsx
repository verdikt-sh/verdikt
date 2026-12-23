import type { FlowGroup as Group } from "@repo/sdk";
import { Link } from "@tanstack/react-router";

import { PageSection } from "~/components/app-shell/page";
import { FlowRow } from "~/features/flows/components/flow-row";
import { RepoMenu } from "~/features/flows/components/repo-menu";

type FlowGroupProps = { group: Group; repoId: string | null };

export function FlowGroup({ group, repoId }: FlowGroupProps) {
  return (
    <div className="px-4 pt-4">
      <PageSection
        title={group.label}
        description={<span className="font-mono">{group.path}</span>}
        action={
          repoId === null ? undefined : (
            <RepoMenu repoId={repoId} name={group.label} />
          )
        }
      >
        {group.flows.length === 0 && repoId !== null ? (
          <p className="-mx-4 border-b px-4 pb-3 text-note-muted">
            No flow yet.{" "}
            <Link
              to="/flows/new"
              search={{ repo: repoId }}
              className="text-foreground underline underline-offset-4"
            >
              Write the first one
            </Link>
          </p>
        ) : (
          <ul aria-label={group.label} className="-mx-4">
            {group.flows.map((flow) => (
              <FlowRow key={flow.id} flow={flow} />
            ))}
          </ul>
        )}
      </PageSection>
    </div>
  );
}
