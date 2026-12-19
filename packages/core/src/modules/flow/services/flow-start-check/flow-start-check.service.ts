import { Injectable } from "@nestjs/common";
import {
  FlowCommandsMissingException,
  FlowInputsRefusedException,
  FlowScriptsNotTrustedException,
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

export interface StartCheck {
  refused: string | null;
  missing: string[];
  questions: StartQuestion[];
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
  ) {}

  public async prepare(launch: FlowLaunch): Promise<StartCheck> {
    const [missing, questions] = await Promise.all([
      this.shell.missing({
        commands: launch.requires,
        path: this.shell.agentEnvironment({}).PATH ?? "",
      }),
      Promise.all(
        this.asked
          .scriptsOf(launch.flow.steps)
          .map((script) => this.questionOf(script)),
      ),
    ]);
    return {
      refused: launch.refused,
      missing,
      questions: questions.filter((question) => question !== null),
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
    const { missing, questions } = await this.prepare(launch);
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
