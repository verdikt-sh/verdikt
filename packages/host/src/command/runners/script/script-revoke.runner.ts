import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";

const HELP = "verdikt help script revoke";
const PERSONAL = "your personal flows, tools and MCP servers";

export class ScriptRevokeRunner implements CommandRunner<"script revoke"> {
  public async plan({
    words: { repo },
    options: { personal },
    at: { names },
  }: RunnerInput<"script revoke">): Promise<CommandPlan> {
    if (personal === (repo !== null)) {
      throw mistyped(
        personal
          ? "--personal is of no repo: give one or the other."
          : "Say which repo, or --personal for your personal flows, tools and MCP servers.",
        HELP,
      );
    }
    if (repo === null) {
      return {
        kind: "do",
        calls: [
          planned("script.revoke", {
            input: { repoId: null },
            about: { title: PERSONAL },
          }),
        ],
        after: () =>
          Promise.resolve({
            data: { repoId: null },
            text: `Revoked the trust of ${PERSONAL}.`,
          }),
      };
    }
    const { id, title } = await names.find("repo", repo);
    return {
      kind: "do",
      calls: [
        planned("script.revoke", {
          input: { repoId: id },
          about: { title, id },
        }),
      ],
    };
  }
}
