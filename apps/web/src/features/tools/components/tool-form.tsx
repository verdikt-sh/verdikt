import type { ToolSummary } from "@repo/sdk";
import { useId, useState } from "react";

import { ToolField } from "~/features/tools/components/tool-field";

export function ToolForm({
  tool,
  runsIn,
}: {
  tool: ToolSummary;
  runsIn: string | null;
}) {
  const id = useId();
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({});
  return (
    <form
      aria-label={`Run ${tool.name}`}
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
      }}
    >
      {tool.inputs.map((input) => (
        <ToolField
          key={input.name}
          id={`${id}-${input.name}`}
          input={input}
          value={typed[input.name] ?? input.default ?? ""}
          repoName={tool.repoName}
          onChange={(value) => {
            setTyped((kept) => ({ ...kept, [input.name]: value }));
          }}
        />
      ))}
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0 text-note-muted">
          {runsIn !== null && <p>Runs in {runsIn}</p>}
        </div>
      </div>
    </form>
  );
}
