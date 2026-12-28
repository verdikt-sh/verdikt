import type { CommandInstall } from "@repo/sdk";

import { Button } from "~/components/ui/button";
import type { CommandInstallChange } from "~/features/settings/api/command-install.mutations";
import { SettingLine } from "~/features/settings/components/setting-line";
import { GENERAL_SETTINGS } from "~/features/settings/lib/general-settings";

type CommandLineRowProps = {
  install: CommandInstall | null;
  changing: boolean;
  onChange: (change: CommandInstallChange) => void;
};

const ACTIONS = {
  absent: { change: "install", label: "Install" },
  installed: { change: "remove", label: "Remove" },
  moved: { change: "install", label: "Repair" },
} as const satisfies Record<
  Exclude<CommandInstall["state"], "in-the-way">,
  { change: CommandInstallChange; label: string }
>;

function Command({ children }: { children: string }) {
  return (
    <code className="font-mono text-command wrap-anywhere select-text">
      {children}
    </code>
  );
}

function InstallDetail({ install }: Pick<CommandLineRowProps, "install">) {
  if (install === null) {
    return "Use Verdikt in your terminal.";
  }
  const { name, state, file, pathLine } = install;
  if (state === "in-the-way") {
    return (
      <>
        Another program has this name: <Command>{file}</Command>
      </>
    );
  }
  if (state === "moved") {
    return (
      <>
        <Command>{name}</Command> opens another copy of Verdikt.
      </>
    );
  }
  if (state === "installed" && pathLine !== null) {
    return (
      <>
        Add this line to the startup file of your shell:{" "}
        <Command>{pathLine}</Command>
      </>
    );
  }
  return (
    <>
      Use <Command>{name}</Command> in your terminal.
    </>
  );
}

export function CommandLineRow({
  install,
  changing,
  onChange,
}: CommandLineRowProps) {
  const action =
    install === null || install.state === "in-the-way"
      ? null
      : ACTIONS[install.state];
  return (
    <SettingLine
      setting={GENERAL_SETTINGS["command-line"]}
      detail={<InstallDetail install={install} />}
    >
      {action !== null && (
        <Button
          size="sm"
          variant="outline"
          disabled={changing}
          onClick={() => {
            onChange(action.change);
          }}
        >
          {action.label}
        </Button>
      )}
    </SettingLine>
  );
}
