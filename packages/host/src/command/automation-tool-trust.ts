import { AutomationLaunch } from "@repo/host/command/automation-launch";
import {
  type CommandPlan,
  isAnswerOf,
  planned,
  type RunnerPlace,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import {
  reviewScripts,
  type TrustAsked,
  trustDetail,
  trustNames,
  trustReviewed,
} from "@repo/host/command/script-review";
import type { Automation, AutomationDetail, StartTool } from "@repo/sdk";

const STOPS: ReadonlySet<string> = new Set(["tool-changed", "tool-untrusted"]);

export class AutomationToolTrust {
  public constructor(private readonly at: RunnerPlace) {}

  public isAsked({ reading }: Automation): boolean {
    return STOPS.has(reading?.stop?.reason ?? "");
  }

  public async plan(detail: AutomationDetail): Promise<CommandPlan> {
    const { id, name, starts } = detail.automation;
    const see = `verdikt automation show ${shellWord(name)}`;
    const tool = await this.toolNamed(
      starts.kind === "tool" ? starts.tool.name : "",
      see,
    );
    const asked: TrustAsked = {
      questions: [],
      tools: [tool],
      covered: [],
      flowTrusts: [],
    };
    reviewScripts(this.at, trustReviewed(asked));
    const input = {
      level: "personal" as const,
      repoId: null,
      name: tool.name,
      fingerprint: tool.fingerprint,
    };
    const grants = await new AutomationLaunch(this.at).grantsOf(detail);
    return {
      kind: "do",
      lookAgain: see,
      calls: [
        planned("automation.trustTool", {
          input,
          about: {
            title: name,
            id,
            detail: trustDetail(asked),
            grants,
            judged: { input, grants },
            reviewed: asked,
          },
        }),
      ],
      after: (answers) => {
        const isTrusted = answers.some(
          (answer) =>
            isAnswerOf("automation.trustTool", answer) &&
            answer.output.outcome === "trusted",
        );
        if (!isTrusted) {
          throw new CommandRefusal({
            code: "COMMAND.CHANGED",
            message: `The tool ${quoted(tool.name)} changed since. Nothing was trusted.`,
            help: "Run the command again.",
          });
        }
        return Promise.resolve({
          data: { trusted: trustNames(asked) },
          text: `Trusted the tool ${quoted(tool.name)}: ${quoted(name)} looks again now. See: ${see}`,
        });
      },
    };
  }

  private async toolNamed(name: string, help: string): Promise<StartTool> {
    const detail = await this.at.host.tool.get({ repoId: null, name });
    if (detail === null) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_READY",
        message: `The tool ${quoted(name)} is no longer there.`,
        help,
      });
    }
    const { approval, trust } = detail;
    return {
      name: detail.name,
      script: detail.script,
      language: detail.language,
      description: detail.description,
      secrets: detail.secrets,
      confirm: detail.confirm,
      helpers: detail.helpers,
      loadsOutside: approval.loadsOutside,
      reason: trust === "changed" ? "changed" : "new",
      fingerprint: approval.fingerprint,
      content: approval.content,
      diff: approval.diff,
      changedBy: detail.changedBy,
      changedAt: detail.changedAt,
    };
  }
}
