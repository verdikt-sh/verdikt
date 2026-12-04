import type { FlowDetail } from "@repo/sdk";
import { ArrowUpRight } from "lucide-react";
import { useState } from "react";

import { PageHeader, PageTitle } from "~/components/app-shell/page";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { openOutside } from "~/lib/open-outside";

type FlowHeadingProps = {
  flow: FlowDetail;
  onRename: (name: string) => void;
  onDescribe: (description: string | null) => void;
};

const FLOW_NAME_LENGTH = 100;

function FlowPlace({ flow }: { flow: FlowDetail }) {
  return (
    <p className="font-mono text-note-muted">
      {flow.label} · {flow.path}
    </p>
  );
}

export function ReadOnlyFlowHeading({ flow }: { flow: FlowDetail }) {
  const { editUrl } = flow;
  return (
    <div className="flex items-start gap-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="font-mono">
          <PageHeader scale="view" title={flow.token} />
        </div>
        {flow.description !== null && (
          <p className="text-intro-muted">{flow.description}</p>
        )}
        <FlowPlace flow={flow} />
      </div>
      {editUrl !== null && (
        <Button
          variant="outline"
          onClick={() => {
            openOutside(editUrl);
          }}
        >
          Edit on GitHub
          <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
        </Button>
      )}
    </div>
  );
}

export function FlowHeading({ flow, onRename, onDescribe }: FlowHeadingProps) {
  const [renaming, setRenaming] = useState(false);
  const description = flow.description ?? "";
  return (
    <div className="flex flex-col gap-1">
      <div className="font-mono">
        <PageTitle
          title={flow.token}
          fieldLabel="Flow name"
          maxLength={FLOW_NAME_LENGTH}
          renaming={renaming}
          onRenamingChange={setRenaming}
          onRename={onRename}
        />
      </div>
      <Input
        key={description}
        variant="inline"
        aria-label="Flow description"
        defaultValue={description}
        placeholder="Add a description"
        spellCheck={false}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.currentTarget.blur();
          }
          if (event.key === "Escape") {
            event.currentTarget.value = description;
            event.currentTarget.blur();
          }
        }}
        onBlur={(event) => {
          const next = event.currentTarget.value.trim();
          if (next !== description) {
            onDescribe(next === "" ? null : next);
          }
        }}
      />
      <FlowPlace flow={flow} />
    </div>
  );
}
