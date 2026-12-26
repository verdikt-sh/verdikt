import type { NotReadyIn } from "@repo/sdk";
import { CircleAlert } from "lucide-react";

import { PageSection } from "~/components/app-shell/page";
import { Card } from "~/components/ui/card";

export function FlowNotReady({ repos }: { repos: readonly NotReadyIn[] }) {
  return (
    <PageSection title="Not ready everywhere">
      <Card edge="border" size="snippet">
        <ul aria-label="Not ready in" className="flex flex-col divide-y">
          {repos.map(({ repo, repoPath, problem }) => (
            <li key={repoPath} className="flex gap-2 px-3 py-2.5">
              <CircleAlert
                aria-hidden="true"
                className="mt-0.5 size-3.5 shrink-0 text-warning"
              />
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="text-item">Not ready in {repo}</p>
                <p className="text-note-muted">{problem}</p>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </PageSection>
  );
}
