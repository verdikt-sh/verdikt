import { useEffect, useRef } from "react";

import { Button } from "~/components/ui/button";
import { FilledText } from "~/features/settings/components/filled-text";
import {
  SettingGroup,
  SettingNote,
} from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { SCRIPT_SETTINGS } from "~/features/settings/lib/script-settings";
import { useCopied } from "~/hooks/use-copied";
import { writeClipboard } from "~/lib/clipboard";
import { formatCount } from "~/lib/format";

const EXAMPLES = [
  {
    file: ".verdikt/launch.sh",
    when: "Runs once, before the agent starts. If it fails, the agent does not start.",
    example: [
      "#!/usr/bin/env bash",
      "set -e",
      "",
      "# Install the dependencies",
      "pnpm install --frozen-lockfile",
      "",
      "# Copy a file git ignores from your checkout, when it has one",
      'git_dir="$(git rev-parse --path-format=absolute --git-common-dir)"',
      'env_file="$(dirname "$git_dir")/.env.local"',
      'if [ -f "$env_file" ]; then cp "$env_file" .env.local; fi',
      "",
      "# Start the services on a port of this task",
      "PORT=$VERDIKT_PORT docker compose up -d",
    ].join("\n"),
  },
  {
    file: ".verdikt/teardown.sh",
    when: "Runs when the task is turned off or archived, to stop what launch.sh started.",
    example: [
      "#!/usr/bin/env bash",
      "",
      "# Stop the services",
      "docker compose down",
    ].join("\n"),
  },
];

type ScriptsExplainedProps = {
  portRangeSize: number | undefined;
  askedFor: boolean;
  onNotCopied: () => void;
};

type CopyExampleProps = {
  file: string;
  example: string;
  onNotCopied: () => void;
};

function CopyExample({ file, example, onNotCopied }: CopyExampleProps) {
  const { copied, markCopied } = useCopied();
  return (
    <Button
      size="sm"
      variant="outline"
      className="min-w-28"
      aria-label={copied ? undefined : `Copy example of ${file}`}
      onClick={() => {
        void writeClipboard({ text: example, html: null }).then((done) => {
          if (done) markCopied();
          else onNotCopied();
        });
      }}
    >
      {copied ? "Copied" : "Copy example"}
    </Button>
  );
}

export function ScriptsExplained({
  portRangeSize,
  askedFor,
  onNotCopied,
}: ScriptsExplainedProps) {
  const shown = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (askedFor) shown.current?.scrollIntoView({ block: "nearest" });
  }, [askedFor]);
  const ports =
    portRangeSize === undefined
      ? "a range of ports"
      : `${formatCount(portRangeSize)} ports`;
  return (
    <SettingGroup
      setting={SCRIPT_SETTINGS["write-scripts"]}
      note="commit one or both to the repository"
    >
      <div ref={shown}>
        {EXAMPLES.map(({ file, when, example }) => (
          <div key={file} className="pb-4">
            <SettingLine
              title={<code className="font-mono text-command">{file}</code>}
              detail={when}
            >
              <CopyExample
                file={file}
                example={example}
                onNotCopied={onNotCopied}
              />
            </SettingLine>
            <FilledText
              label={`Example of ${file}`}
              text={example}
              fields={false}
            />
          </div>
        ))}
        <SettingNote>
          Each task keeps {ports} of its own.{" "}
          <code className="font-mono text-command">$VERDIKT_PORT</code> is the
          first one, so two tasks never use the same port.
        </SettingNote>
      </div>
    </SettingGroup>
  );
}
