import { Injectable } from "@nestjs/common";
import type {
  CommandLauncherState,
  CommandLauncherTarget,
  SeenFile,
} from "@repo/core/modules/command-install/domain/command-launcher/command-launcher.types";

const MARKER = "# verdikt-command-launcher";
const MARKER_LINE = 1;
const HOME_SHOWN = "$HOME";

export interface PathLineInput {
  folder: string;
  home: string;
  shell: string;
}

function quoted(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

@Injectable()
export class CommandLauncherDomainService {
  public scriptOf({
    name,
    executable,
    client,
    dataFolder,
    opens,
  }: CommandLauncherTarget): string {
    return [
      "#!/bin/sh",
      MARKER,
      `app=${quoted(executable)}`,
      'if [ ! -x "$app" ]; then',
      '  echo "Verdikt is no longer at $app. Open it, then repair the command in Settings, General." >&2',
      "  exit 4",
      "fi",
      `export VERDIKT_COMMAND_HOME=${quoted(dataFolder)}`,
      `export VERDIKT_COMMAND_APP=${opens ? '"$app"' : "''"}`,
      `export VERDIKT_COMMAND_NAME=${quoted(name)}`,
      "export ELECTRON_RUN_AS_NODE=1",
      `exec "$app" ${quoted(client)} "$@"`,
      "",
    ].join("\n");
  }

  public stateOf(
    seen: SeenFile,
    target: CommandLauncherTarget | null,
  ): CommandLauncherState {
    if (seen === null) {
      return "absent";
    }
    if (
      seen.kind === "other" ||
      seen.text.split("\n")[MARKER_LINE] !== MARKER
    ) {
      return "in-the-way";
    }
    return target !== null && seen.text === this.scriptOf(target)
      ? "installed"
      : "moved";
  }

  public pathLineOf({ folder, home, shell }: PathLineInput): string {
    if (shell.endsWith("/fish")) {
      return `fish_add_path ${quoted(folder)}`;
    }
    const shown = folder.startsWith(`${home}/`)
      ? `${HOME_SHOWN}${folder.slice(home.length)}`
      : folder;
    return `export PATH="${shown}:$PATH"`;
  }
}
