import type { FlowExample, Repo } from "@repo/sdk";
import { useNavigate } from "@tanstack/react-router";

import { useAddFlowExample } from "~/api/flow-example.queries";
import { Button } from "~/components/ui/button";
import { Card, CardTitle } from "~/components/ui/card";
import { notifyFailure } from "~/lib/notify";

function ExampleFiles({ files, taken }: Pick<FlowExample, "files" | "taken">) {
  return (
    <ul aria-label="Files" className="flex flex-col gap-1">
      {files.map(({ path, exists }) => (
        <li
          key={path}
          className="flex flex-wrap items-baseline justify-between gap-x-3"
        >
          <span className="min-w-0 font-mono text-command wrap-anywhere">
            {path}
          </span>
          {exists && !taken && (
            <span className="text-detail-muted">
              already there, left as it is
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

export function NewFlowExample({
  example: { name, description, taken, files },
  repo,
}: {
  example: FlowExample;
  repo: Repo;
}) {
  const navigate = useNavigate();
  const add = useAddFlowExample();
  const addIt = (): void => {
    add.mutate(
      { repoId: repo.id, name },
      {
        onSuccess: ({ id }) => {
          void navigate({ to: "/flows/$flowId", params: { flowId: id } });
        },
        onError: (error) => {
          notifyFailure(error, "FLOW.FILE_NOT_CREATED");
        },
      },
    );
  };
  return (
    <Card edge="border" size="sm">
      <section aria-label={`/${name}`} className="flex flex-col gap-3 px-3">
        <div className="flex flex-col gap-1">
          <CardTitle>
            <span className="font-mono">/{name}</span>
          </CardTitle>
          <p>{description}</p>
        </div>
        <ExampleFiles files={files} taken={taken} />
        <p className="text-note-muted">
          {taken
            ? `${repo.name} already has a flow named /${name}.`
            : `Verdikt writes these files in your checkout of ${repo.name}, on the branch it is on. They are yours to change. Nothing is pushed.`}
        </p>
        <div>
          <Button size="sm" disabled={taken || add.isPending} onClick={addIt}>
            Add to {repo.name}
          </Button>
        </div>
      </section>
    </Card>
  );
}
