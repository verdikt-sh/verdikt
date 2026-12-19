import { Injectable } from "@nestjs/common";
import {
  type FoundSecret,
  FlowSecretService,
} from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  FlowCommandsMissingException,
  FlowInputsRefusedException,
  FlowScriptsNotTrustedException,
  FlowSecretsUnavailableException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { FlowLaunch } from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  type AskedLevel,
  type AskedScript,
  AskedScriptsDomainService,
} from "@repo/core/modules/flow/domain/services/asked-scripts/asked-scripts.domain-service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import {
  type ScriptDiff,
  TrustService,
} from "@repo/core/modules/trust/trust.service";

export interface StartQuestion {
  level: AskedLevel;
  root: string;
  script: string;
  reason: "new" | "changed";
  fingerprint: string;
  content: string;
  diff: ScriptDiff | null;
}

export type StartSecret = FoundSecret;

export interface StartCheck {
  flow: string | null;
  refused: string | null;
  missing: string[];
  questions: StartQuestion[];
  secrets: StartSecret[];
}

export interface StartTrustInput {
  launch: FlowLaunch;
  questions: readonly StartQuestion[];
}

@Injectable()
export class FlowStartCheckService {
  public constructor(
    private readonly trusts: TrustService,
    private readonly shell: ShellEnvironmentService,
    private readonly asked: AskedScriptsDomainService,
    private readonly flowSecrets: FlowSecretService,
  ) {}

  public async prepare(launch: FlowLaunch): Promise<StartCheck> {
    const [missing, questions, secrets] = await Promise.all([
      this.shell.missing({
        commands: launch.requires,
        path: this.shell.agentEnvironment({}).PATH ?? "",
      }),
      Promise.all(
        this.asked
          .scriptsOf(launch.flow.steps)
          .map((script) => this.questionOf(script)),
      ),
      this.flowSecrets.lookup({
        flow: launch.flow.name,
        names: this.secretsOf(launch),
      }),
    ]);
    return {
      flow: launch.flow.name,
      refused: launch.refused,
      missing,
      questions: questions.filter((question) => question !== null),
      secrets,
    };
  }

  public async trust({ launch, questions }: StartTrustInput): Promise<number> {
    const approved = await Promise.all(
      this.asked
        .scriptsOf(launch.flow.steps)
        .filter((script) =>
          questions.some(
            (question) =>
              question.root === script.root &&
              question.script === script.path &&
              question.fingerprint === script.fingerprint,
          ),
        )
        .map((script) =>
          this.trusts.approve({
            root: script.root,
            script: script.path,
            content: script.content,
            fingerprint: script.fingerprint,
          }),
        ),
    );
    return approved.filter((answer) => answer.question === null).length;
  }

  public async check(launch: FlowLaunch): Promise<void> {
    if (launch.refused !== null) {
      throw new FlowInputsRefusedException(launch.refused);
    }
    const { missing, questions, secrets } = await this.prepare(launch);
    if (questions.length > 0) {
      throw new FlowScriptsNotTrustedException(
        "a script of the flow is not approved",
        { metadata: { scripts: questions.map(({ script }) => script) } },
      );
    }
    if (missing.length > 0) {
      throw new FlowCommandsMissingException(
        "a command the flow requires is missing",
        { metadata: { commands: missing } },
      );
    }
    const unfound = secrets.filter(({ ready }) => !ready);
    if (unfound.length > 0) {
      throw new FlowSecretsUnavailableException(
        "a secret a step of the flow names cannot be used",
        { metadata: { secrets: unfound.map(({ name }) => name) } },
      );
    }
  }

  private secretsOf(launch: FlowLaunch): string[] {
    return [
      ...new Set(
        launch.flow.steps.flatMap((step) =>
          step.kind === "script" ? step.secrets : [],
        ),
      ),
    ];
  }

  private async questionOf(script: AskedScript): Promise<StartQuestion | null> {
    const { question } = await this.trusts.check({
      root: script.root,
      script: script.path,
      content: script.content,
    });
    return question === null
      ? null
      : {
          level: script.level,
          root: script.root,
          script: script.path,
          reason: question.kind === "changed" ? "changed" : "new",
          fingerprint: question.fingerprint,
          content: question.content,
          diff: question.diff,
        };
  }
}
