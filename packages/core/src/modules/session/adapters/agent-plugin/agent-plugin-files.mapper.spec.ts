import { AGENT_COMMAND_HOOK } from "@repo/core/modules/session/adapters/agent-plugin/agent-command-hook.template";
import { AgentPluginFilesMapper } from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin-files.mapper";
import {
  AGENT_COMMAND_PATH,
  AGENT_COMMAND_SCRIPT_PATH,
  AGENT_PLUGIN_MANIFEST,
  REPORT_ISSUE_SKILL_PATH,
} from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.constants";
import { REPORT_ISSUE_SKILL } from "@repo/core/modules/session/domain/session/agent-skill.catalog";
import { describe, expect, it } from "vitest";

const PLACE = {
  folder: "/data/agent plugin",
  executable: "/Applications/Verdikt's.app/verdikt",
};

const files = new AgentPluginFilesMapper().filesOf({ ...PLACE, client: null });

describe("AgentPluginFilesMapper", () => {
  it("writes only the manifest, the verdikt command and the skill that reports an issue: no slash command, other skill or hook that could hide one of the project's or the user's", () => {
    expect(files.map(({ path }) => path)).toEqual([
      AGENT_PLUGIN_MANIFEST,
      AGENT_COMMAND_PATH,
      AGENT_COMMAND_SCRIPT_PATH,
      REPORT_ISSUE_SKILL_PATH,
    ]);
    expect(
      files.filter(({ path }) =>
        /^(?:commands|skills|hooks|agents)\//u.test(path),
      ),
    ).toEqual([expect.objectContaining({ path: REPORT_ISSUE_SKILL_PATH })]);
  });

  it("adds one verdikt to the PATH, and nothing else there, once the client of the app is known", () => {
    const more = new AgentPluginFilesMapper().filesOf({
      ...PLACE,
      client: "/Applications/app.asar/dist/cli/verdikt.cjs",
    });

    expect(more.filter(({ path }) => path.startsWith("bin/"))).toEqual([
      {
        path: "bin/verdikt",
        content: [
          "#!/bin/sh",
          `ELECTRON_RUN_AS_NODE=1 exec '/Applications/Verdikt'\\''s.app/verdikt' '/Applications/app.asar/dist/cli/verdikt.cjs' "$@"`,
          "",
        ].join("\n"),
        mode: 0o755,
      },
    ]);
    expect(more).toHaveLength(files.length + 1);
  });

  it("writes the skill where Claude Code reads the skills of a plugin, as the catalog has it", () => {
    expect(files.find(({ path }) => path.startsWith("skills/"))).toEqual({
      path: "skills/report-verdikt-issue/SKILL.md",
      content: REPORT_ISSUE_SKILL,
      mode: 0o644,
    });
  });

  it("tries the light path of a hook, then runs the script of the plugin folder with the app's executable, each path quoted for the shell", () => {
    expect(files[1]?.content).toBe(
      [
        "#!/bin/sh",
        AGENT_COMMAND_HOOK,
        `ELECTRON_RUN_AS_NODE=1 exec '/Applications/Verdikt'\\''s.app/verdikt' '/data/agent plugin/lib/verdikt.cjs' "$@"`,
        "",
      ].join("\n"),
    );
  });
});
