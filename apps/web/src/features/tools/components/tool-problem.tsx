import type { ToolProblem as Problem } from "@repo/sdk";
import { CircleAlert } from "lucide-react";

import { PageSection } from "~/components/app-shell/page";
import { Card } from "~/components/ui/card";

function placesOf({ files, line }: Problem): string[] {
  return line === null
    ? files
    : files.map((file) => `${file} · line ${String(line)}`);
}

export function ToolProblem({ problem }: { problem: Problem }) {
  return (
    <PageSection title="Problem" titleRole="heading">
      <Card tone="destructive" edge="border" size="snippet">
        <div className="flex gap-2 border-b border-destructive/20 px-3 py-2.5">
          <CircleAlert
            aria-hidden="true"
            className="mt-0.5 size-3.5 shrink-0 text-destructive"
          />
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="text-item">{problem.reason}</p>
            {placesOf(problem).map((place) => (
              <p
                key={place}
                className="font-mono text-detail-muted wrap-anywhere"
              >
                {place}
              </p>
            ))}
          </div>
        </div>
        <p className="px-3 py-2 text-note-muted">
          The tool cannot run until this is fixed.
        </p>
      </Card>
    </PageSection>
  );
}
