import { CopyInstallCommand } from "~/components/copy-install-command";
import { Card } from "~/components/ui/card";

type InstallCommandProps = {
  agent: string;
  command: string;
  onCopied: () => void;
};

export function InstallCommand(props: InstallCommandProps) {
  return (
    <Card tone="code" size="snippet">
      <div className="flex items-center gap-2 py-1.5 pr-1.5 pl-3">
        <code className="min-w-0 flex-1 truncate font-mono text-command text-code-foreground">
          {props.command}
        </code>
        <CopyInstallCommand {...props} />
      </div>
    </Card>
  );
}
