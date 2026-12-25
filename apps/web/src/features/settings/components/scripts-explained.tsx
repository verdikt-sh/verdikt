import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { SCRIPT_SETTINGS } from "~/features/settings/lib/script-settings";
import { useCopied } from "~/hooks/use-copied";
import { writeClipboard } from "~/lib/clipboard";
import { formatCount } from "~/lib/format";

const TEMPLATE = [
  "#!/usr/bin/env bash",
  "pnpm install --frozen-lockfile",
  "cp ../.env.local .env.local",
  "PORT=$VERDIKT_PORT docker compose up -d",
].join("\n");

type ScriptsExplainedProps = {
  portRangeSize: number | undefined;
  needed: boolean;
  askedFor: boolean;
  onNotCopied: () => void;
};

function Code({ children }: { children: ReactNode }) {
  return <code className="font-mono text-command">{children}</code>;
}

function CopyTemplate({ onNotCopied }: { onNotCopied: () => void }) {
  const { copied, markCopied } = useCopied();
  return (
    <Button
      size="sm"
      variant="outline"
      className="min-w-28"
      onClick={() => {
        void writeClipboard({ text: TEMPLATE, html: null }).then((done) => {
          if (done) markCopied();
          else onNotCopied();
        });
      }}
    >
      {copied ? "Copied" : "Copy template"}
    </Button>
  );
}

function Explanation({
  portRangeSize,
  onNotCopied,
}: Pick<ScriptsExplainedProps, "portRangeSize" | "onNotCopied">) {
  return (
    <>
      <SettingLine
        title={<Code>.verdikt/launch.sh</Code>}
        detail="Runs once, before the agent starts. If it fails, the agent does not start."
      >
        <CopyTemplate onNotCopied={onNotCopied} />
      </SettingLine>
      <pre className="py-3 font-mono text-note-muted wrap-anywhere whitespace-pre-wrap">
        {TEMPLATE}
      </pre>
      <SettingLine
        title={<Code>.verdikt/teardown.sh</Code>}
        detail="Runs when the task is turned off or archived."
      />
      <SettingLine
        title={<Code>$VERDIKT_PORT</Code>}
        detail={
          portRangeSize === undefined
            ? "The first port of a range kept for the task."
            : `The first of ${formatCount(portRangeSize)} ports kept for the task.`
        }
      />
    </>
  );
}

export function ScriptsExplained({
  needed,
  askedFor,
  ...explanation
}: ScriptsExplainedProps) {
  const [picked, setPicked] = useState<boolean | null>(null);
  const shown = useRef<HTMLDivElement>(null);
  const open = picked ?? (askedFor || needed);
  const explanationId = useId();
  const action = open ? "Hide" : "Show";
  useEffect(() => {
    if (askedFor) shown.current?.scrollIntoView({ block: "nearest" });
  }, [askedFor]);
  return (
    <SettingGroup
      setting={SCRIPT_SETTINGS["write-scripts"]}
      action={
        <Button
          size="sm"
          variant="ghost-muted"
          aria-expanded={open}
          aria-controls={explanationId}
          aria-label={`${action} how scripts work`}
          onClick={() => {
            setPicked(!open);
          }}
        >
          {action}
        </Button>
      }
    >
      <div ref={shown} id={explanationId} className="divide-y divide-border/60">
        {open && <Explanation {...explanation} />}
      </div>
    </SettingGroup>
  );
}
