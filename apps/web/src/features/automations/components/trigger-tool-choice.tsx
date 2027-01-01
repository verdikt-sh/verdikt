import type { TriggerTool } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { useId } from "react";

import { TrustBadge } from "~/components/script-to-trust-card";
import { Button, buttonVariants } from "~/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "~/components/ui/field";
import { InlineCode } from "~/components/ui/inline-code";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import type { TriggerForm } from "~/features/automations/hooks/use-trigger-form";
import { triggerToolKeyOf } from "~/features/automations/lib/trigger-draft";
import { MESSAGES } from "~/lib/messages";
import { toolSearchIn } from "~/lib/tool-ref";

type TriggerToolChoiceProps = {
  id: string;
  form: TriggerForm;
  repoNameOf: (repoId: string | null) => string | null;
  error: string | null;
  onRead: () => void;
};

const NEW_TOOL = { where: "personal" } as const;

const NOTE_LINK =
  "max-w-fit rounded-sm text-note-muted underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50";

function NoTool({ id }: { id: string }) {
  return (
    <Field id={id}>
      <FieldLabel asChild>
        <span>Tool</span>
      </FieldLabel>
      <p className="text-item">No tool can start this automation yet.</p>
      <FieldDescription scale="note">
        It takes a script, of yours or of the repository, that looks somewhere
        and prints what it found, with <InlineCode>trigger: true</InlineCode> in
        its header. In New tool, say what to watch and an agent writes it.
      </FieldDescription>
      <div>
        <Link
          to="/flows/tools/new"
          search={NEW_TOOL}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          New tool
        </Link>
      </div>
    </Field>
  );
}

function ToolName({
  name,
  repoName,
}: {
  name: string;
  repoName: string | null;
}) {
  return (
    <>
      <span className="font-mono text-row">{name}</span>
      {repoName !== null && (
        <span className="ml-2 text-note-muted">{repoName}</span>
      )}
    </>
  );
}

function ToolOption({
  tool,
  repoName,
}: {
  tool: TriggerTool;
  repoName: string | null;
}) {
  return (
    <SelectItem value={triggerToolKeyOf(tool)} textValue={tool.name}>
      <ToolName name={tool.name} repoName={repoName} />
      {tool.problem !== null && (
        <span className="ml-2 text-note-muted">cannot run</span>
      )}
    </SelectItem>
  );
}

function TrustState({
  tool,
  onRead,
}: {
  tool: TriggerTool;
  onRead: () => void;
}) {
  if (tool.trust === "trusted" || tool.problem !== null) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-note-muted">
      <TrustBadge trust={tool.trust} />
      <span className="min-w-0 flex-1 basis-48">
        {tool.trust === "new"
          ? "You have not trusted its script yet. Verdikt does not run it until you do."
          : "Its script changed since you trusted it. Verdikt does not run it until you trust the change."}
      </span>
      <Button type="button" variant="outline" size="sm" onClick={onRead}>
        Read the script
      </Button>
    </div>
  );
}

function ToolsNotLoaded({ onRetry }: { onRetry: () => void }) {
  const { text, action } = MESSAGES["TRIGGER.TOOLS_NOT_LOADED"];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <FieldError>{text}</FieldError>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        {action}
      </Button>
    </div>
  );
}

export function TriggerToolChoice({
  id,
  form: { tools, failed, reread, ref, tool, change },
  repoNameOf,
  error,
  onRead,
}: TriggerToolChoiceProps) {
  const own = useId();
  if (tools?.length === 0 && ref === null) {
    return <NoTool id={id} />;
  }
  const described = `${own}-about`;
  const invalid = error === null ? undefined : true;
  return (
    <Field data-invalid={invalid}>
      <FieldLabel htmlFor={id}>Tool</FieldLabel>
      <Select
        value={tool === null ? "" : triggerToolKeyOf(tool)}
        onValueChange={(key) => {
          const picked = tools?.find((one) => triggerToolKeyOf(one) === key);
          if (picked !== undefined) {
            const { level, repoId, name } = picked;
            change({ tool: { level, repoId, name } });
          }
        }}
      >
        <SelectTrigger
          id={id}
          className="w-full"
          aria-invalid={invalid}
          aria-describedby={described}
        >
          <SelectValue
            placeholder={
              ref === null ? (
                "Choose a tool"
              ) : (
                <span>
                  <ToolName name={ref.name} repoName={repoNameOf(ref.repoId)} />
                </span>
              )
            }
          />
        </SelectTrigger>
        <SelectContent position="popper">
          {tools?.map((one) => (
            <ToolOption
              key={triggerToolKeyOf(one)}
              tool={one}
              repoName={repoNameOf(one.repoId)}
            />
          ))}
        </SelectContent>
      </Select>
      {error === null ? (
        <FieldDescription id={described} scale="note">
          {tool?.description}
        </FieldDescription>
      ) : (
        <FieldError id={described}>{error}</FieldError>
      )}
      {failed && <ToolsNotLoaded onRetry={reread} />}
      {tool !== null && <TrustState tool={tool} onRead={onRead} />}
      <div className="flex flex-wrap gap-3">
        {tool !== null && (
          <Link
            to="/flows/tools/$"
            params={{ _splat: tool.name }}
            search={toolSearchIn(tool.repoId)}
            className={NOTE_LINK}
          >
            Open the tool
          </Link>
        )}
        <Link to="/flows/tools/new" search={NEW_TOOL} className={NOTE_LINK}>
          New tool
        </Link>
      </div>
    </Field>
  );
}
