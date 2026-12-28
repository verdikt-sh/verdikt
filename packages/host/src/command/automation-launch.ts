import { agentNamed } from "@repo/host/command/agent-names";
import type { RunnerPlace } from "@repo/host/command/command-plan";
import { shellWord } from "@repo/host/command/command-text";
import { startRefOf } from "@repo/host/command/repo-here";
import {
  reviewScripts,
  trustIn,
  trustReviewed,
  untrusted,
  waitsForTrust,
} from "@repo/host/command/script-review";
import {
  AS_PREFERRED,
  sessionChoices,
} from "@repo/host/command/session-choices";
import type {
  AutomationDetail,
  PermissionMode,
  PreparedStart,
  Repo,
} from "@repo/sdk";
import { keptChoiceOf } from "@repo/sdk/start-choice";

export interface AutomationStart {
  readonly flowName: string;
  readonly repo: Pick<Repo, "id" | "name" | "startBranch"> | null;
  readonly launchText: string | null;
  readonly inputs: Readonly<Record<string, string>>;
  readonly agent: AutomationDetail["agent"];
}

export interface CheckedStart {
  readonly check: PreparedStart | null;
  readonly grants: readonly PermissionMode[];
}

export class AutomationLaunch {
  public constructor(private readonly at: RunnerPlace) {}

  public async check({
    flowName,
    repo,
    launchText,
    inputs,
    agent,
  }: AutomationStart): Promise<CheckedStart> {
    const { choices, permissionMode } = await this.choicesOf(agent);
    const check =
      repo === null
        ? null
        : await this.at.host.flow
            .prepare({
              repoId: repo.id,
              prompt:
                launchText === null
                  ? `/${flowName}`
                  : `/${flowName} ${launchText}`,
              inputs: launchText === null ? { ...inputs } : null,
              from: "base",
              ...choices,
              permissionMode,
              stepsAgent: agent?.id ?? null,
              startRef: startRefOf(repo, null),
              taskId: null,
            })
            .catch(() => null);
    const asked = check?.permissionMode ?? null;
    return {
      check,
      grants: [permissionMode, ...(asked === null ? [] : [asked])],
    };
  }

  private async choicesOf(agent: AutomationDetail["agent"]) {
    if (agent !== null) {
      const { id: _id, ...choices } = agent;
      return { choices, permissionMode: agent.permissionMode };
    }
    const [choices, preferences, byDefault] = await Promise.all([
      sessionChoices(this.at, AS_PREFERRED),
      this.at.host.preference.get(),
      agentNamed(this.at.host, null),
    ]);
    const { permissionMode } = keptChoiceOf(preferences, byDefault);
    return { choices, permissionMode };
  }

  public async grantsOf({
    automation: { flow, repo },
    launchText,
    inputs,
    agent,
  }: AutomationDetail): Promise<CheckedStart["grants"]> {
    const { repos } = await this.at.host.repo.list();
    const { grants } = await this.check({
      flowName: flow.name,
      repo: repos.find(({ id }) => id === repo.id) ?? null,
      launchText,
      inputs,
      agent,
    });
    return grants;
  }

  public async trusted(
    start: AutomationStart,
  ): Promise<CheckedStart["grants"]> {
    const { check, grants } = await this.check(start);
    const asked = check === null ? null : trustIn(check);
    if (asked !== null && waitsForTrust(asked)) {
      reviewScripts(this.at, trustReviewed(asked));
      throw untrusted(asked, {
        help: [
          `verdikt flow trust ${shellWord(start.flowName)}`,
          ...(start.repo === null
            ? []
            : [`--repo ${shellWord(start.repo.name)}`]),
        ].join(" "),
      });
    }
    return grants;
  }
}
