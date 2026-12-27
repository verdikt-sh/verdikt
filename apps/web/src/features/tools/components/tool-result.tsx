import type { ToolCallDetail, ToolCallOutput } from "@repo/sdk";
import { Check, Copy } from "lucide-react";

import { PageSection } from "~/components/app-shell/page";
import { LongText } from "~/components/long-text";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { ToolLog } from "~/features/tools/components/tool-log";
import {
  callSeconds,
  type CallState,
  callStateOf,
  resultJson,
} from "~/features/tools/lib/tool-call-text";
import { useCopied } from "~/hooks/use-copied";
import { writeClipboard } from "~/lib/clipboard";
import { formatSeconds } from "~/lib/format";
import { notify } from "~/lib/notify";
import type { FollowedCall } from "~/lib/tool-queries";

const STATES = {
  running: { label: "Running", variant: "caution" },
  passed: { label: "Passed", variant: "yours" },
  failed: { label: "Failed", variant: "destructive" },
  stopped: { label: "Stopped", variant: "tag" },
  refused: { label: "Not run", variant: "tag" },
} as const satisfies Record<
  CallState,
  { label: string; variant: "caution" | "yours" | "destructive" | "tag" }
>;

function Status({ call }: { call: ToolCallDetail }) {
  const { label, variant } = STATES[callStateOf(call)];
  const seconds = callSeconds(call);
  return (
    <span role="status" className="flex items-center gap-2 self-center">
      <Badge variant={variant}>{label}</Badge>
      {seconds !== null && seconds > 0 && (
        <span className="text-note-muted tabular-nums">
          {formatSeconds(seconds)} s
        </span>
      )}
    </span>
  );
}

function CopyButton({ label, text }: { label: string; text: string }) {
  const { copied, markCopied } = useCopied();
  return (
    <Button
      variant="ghost-muted"
      size="icon-xs"
      aria-label={copied ? "Copied" : label}
      title={label}
      onClick={() => {
        void writeClipboard({ text, html: null }).then((done) => {
          if (done) markCopied();
          else notify("TOOL.NOT_COPIED");
        });
      }}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
    </Button>
  );
}

function Output({
  output: { name, value, isCut },
}: {
  output: ToolCallOutput;
}) {
  return (
    <div className="group grid min-h-10 grid-cols-[6rem_minmax(0,1fr)_auto] items-center gap-3 border-b py-1.5 font-mono text-item">
      <dt title={name} className="truncate text-muted-foreground">
        {name}
      </dt>
      <dd className="col-span-2 grid grid-cols-subgrid items-center">
        <div className="min-w-0">
          <LongText lines={6}>{value ?? "null"}</LongText>
          {isCut && (
            <p className="font-sans text-note-muted">
              Too long to keep whole: this is its start.
            </p>
          )}
        </div>
        <CopyButton label={`Copy ${name}`} text={value ?? "null"} />
      </dd>
    </div>
  );
}

function Outcome({ call }: { call: ToolCallDetail }) {
  const state = callStateOf(call);
  if (state === "running" || state === "stopped") return null;
  if (call.failure !== null) {
    return (
      <Card size="tile" tone="destructive" role="alert">
        <LongText lines={6} className="text-item">
          {call.failure}
        </LongText>
      </Card>
    );
  }
  if (call.outputs === null || call.outputs.length === 0) {
    return (
      <p className="border-t pt-3 text-note-muted">It gave nothing back.</p>
    );
  }
  return (
    <dl aria-label="Result" className="border-t">
      {call.outputs.map((output) => (
        <Output key={output.name} output={output} />
      ))}
    </dl>
  );
}

export function ToolResult({
  followed,
  call,
}: {
  followed: FollowedCall;
  call: ToolCallDetail;
}) {
  const outputs = call.outputs ?? [];
  return (
    <PageSection
      title="Result"
      titleRole="heading"
      description={<Status call={call} />}
      action={
        outputs.length > 1 ? (
          <CopyButton
            label="Copy the result as JSON"
            text={resultJson(outputs)}
          />
        ) : undefined
      }
    >
      <div className="flex flex-col gap-2">
        <Outcome call={call} />
        <ToolLog key={call.id} log={followed} />
      </div>
    </PageSection>
  );
}
