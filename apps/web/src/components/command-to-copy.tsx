import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { useCopied } from "~/hooks/use-copied";
import { writeClipboard } from "~/lib/clipboard";
import { notify } from "~/lib/notify";

type CommandToCopyProps = { label: string; command: string };

export function CommandToCopy({ label, command }: CommandToCopyProps) {
  const { copied, markCopied } = useCopied();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2 text-body">
        {label}
        <Button
          size="xs"
          variant="ghost"
          aria-label={copied ? undefined : `Copy: ${label}`}
          onClick={() => {
            void writeClipboard({ text: command, html: null }).then((done) => {
              if (done) markCopied();
              else notify("SERVER_UPDATE.COMMAND_NOT_COPIED");
            });
          }}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <Card tone="code" size="snippet">
        <pre className="px-3 py-2 font-mono text-command wrap-anywhere whitespace-pre-wrap text-code-foreground">
          {command}
        </pre>
      </Card>
    </div>
  );
}
