import { AgentPluginFilesMapper } from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin-files.mapper";
import {
  AGENT_COMMAND_PATH,
  AGENT_COMMAND_SCRIPT_PATH,
  AGENT_PLUGIN_MANIFEST,
} from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.constants";
import { describe, expect, it } from "vitest";

const files = new AgentPluginFilesMapper().filesOf({
  folder: "/data/agent plugin",
  executable: "/Applications/Verdikt's.app/verdikt",
});

describe("AgentPluginFilesMapper", () => {
  it("writes only the manifest and the verdikt command: no slash command, skill or hook that could hide one of the project's or the user's", () => {
    expect(files.map(({ path }) => path)).toEqual([
      AGENT_PLUGIN_MANIFEST,
      AGENT_COMMAND_PATH,
      AGENT_COMMAND_SCRIPT_PATH,
    ]);
    expect(
      files.filter(({ path }) =>
        /^(?:commands|skills|hooks|agents)\//u.test(path),
      ),
    ).toEqual([]);
  });

  it("runs the script of the plugin folder with the app's executable, each path quoted for the shell", () => {
    expect(files[1]?.content).toBe(
      [
        "#!/bin/sh",
        `ELECTRON_RUN_AS_NODE=1 exec '/Applications/Verdikt'\\''s.app/verdikt' '/data/agent plugin/lib/verdikt.cjs' "$@"`,
        "",
      ].join("\n"),
    );
  });
});
