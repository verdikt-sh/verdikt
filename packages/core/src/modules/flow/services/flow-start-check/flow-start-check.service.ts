import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  type FoundSecret,
  FlowSecretService,
} from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  FlowCommandsMissingException,
  FlowInputsRefusedException,
  FlowScriptGoneException,
  FlowScriptUnreadableException,
  FlowScriptsNotTrustedException,
  FlowSecretsUnavailableException,
  FlowSignInMissingException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type {
  FlowLaunch,
  FlowLevel,
  FrozenScript,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LaunchTools } from "@repo/core/modules/flow/domain/flow/launch-tools.types";
import { runsInSession } from "@repo/core/modules/flow/domain/flow/session-step.types";
import type { UnreadScript } from "@repo/core/modules/flow/domain/flow/unread-script.types";
import { AskedScriptsDomainService } from "@repo/core/modules/flow/domain/services/asked-scripts/asked-scripts.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import {
  type McpServer,
  McpServerService,
  type McpSignInStart,
} from "@repo/core/modules/mcp-server/mcp-server.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import {
  type ShownTool,
  type ToolStartQuestion,
  ToolService,
} from "@repo/core/modules/tool/tool.service";
import {
  type ScriptDiff,
  TrustService,
} from "@repo/core/modules/trust/trust.service";

export type StartQuestionRole = "launch" | "flow";

export interface StartQuestion {
  role: StartQuestionRole;
  level: FlowLevel;
  root: string;
  script: string;
  reason: "new" | "changed";
  fingerprint: string;
  content: string;
  diff: ScriptDiff | null;
}

export type StartSecret = FoundSecret;
export type { McpSignInStart };

export interface StartSignIn {
  server: string;
  url: string;
  signedIn: boolean;
}

export interface StartSignInInput {
  launch: FlowLaunch | null;
  server: string;
}

type RemoteServer = Extract<McpServer, { kind: "remote" }>;

export interface StartTools {
  branch: string | null;
  questions: ToolStartQuestion[];
  canLeaveOut: boolean;
  secrets: StartSecret[];
}

export interface TaskStartInput {
  launchScript: FrozenScript | null;
  tools: LaunchTools | null;
}

export interface FlowCheckInput {
  launch: FlowLaunch;
  withoutTools: readonly string[];
}

export interface StartCheck {
  flow: string | null;
  refused: string | null;
  missing: string[];
  questions: StartQuestion[];
  secrets: StartSecret[];
  signIns: StartSignIn[];
  tools: StartTools | null;
}

export interface StartTrustInput {
  launch: FlowLaunch;
  questions: readonly StartQuestion[];
  tools: readonly ShownTool[];
}

export interface ScriptCheckInput {
  flow: string;
  script: FrozenScript;
  secrets: string[];
}

export interface TaskTrustInput extends TaskStartInput {
  questions: readonly StartQuestion[];
  shown: readonly ShownTool[];
}

export interface ScriptTrustInput {
  script: FrozenScript;
  questions: readonly StartQuestion[];
}

@Injectable()
export class FlowStartCheckService {
  public constructor(
    private readonly trusts: TrustService,
    private readonly shell: ShellEnvironmentService,
    private readonly asked: AskedScriptsDomainService,
    private readonly flowSecrets: FlowSecretService,
    private readonly mcp: McpServerService,
    private readonly agents: StepAgentDomainService,
    private readonly tools: ToolService,
  ) {}

  public async prepareTask({
    launchScript,
    tools,
  }: TaskStartInput): Promise<StartCheck> {
    return {
      flow: null,
      refused: null,
      missing: [],
      questions: this.withRoles(
        await this.questionsOf(
          this.asked.unique(launchScript === null ? [] : [launchScript]),
        ),
        launchScript,
      ),
      secrets: [],
      signIns: [],
      tools: await this.toolsAskedByHand(tools),
    };
  }

  public async prepare(launch: FlowLaunch): Promise<StartCheck> {
    this.refuseUnread(launch.unread);
    const [missing, questions, secrets, signIns, tools] = await Promise.all([
      this.shell.missing([
        ...launch.requires,
        ...this.playedOf(launch).flatMap((step) =>
          step.kind === "flow" ? step.flow.requires : [],
        ),
        ...this.agentsOf(launch),
      ]),
      this.questionsOf(this.askedOf(launch)),
      this.flowSecrets.lookup({
        flow: launch.flow.name,
        names: this.secretsOf(launch),
      }),
      Promise.all(
        this.remotesOf(launch).map(async ({ name, url }) => ({
          server: name,
          url,
          signedIn: await this.mcp.signedIn(url),
        })),
      ),
      this.toolsAsked(launch.tools),
    ]);
    return {
      flow: launch.flow.name,
      refused: launch.refused,
      missing,
      questions: this.withRoles(questions, launch.launchScript),
      secrets,
      signIns,
      tools,
    };
  }

  public signIn({ launch, server }: StartSignInInput): Promise<McpSignInStart> {
    return this.mcp.signIn(this.remoteNamed({ launch, server }).url);
  }

  public signInSettled({ launch, server }: StartSignInInput): Promise<boolean> {
    return this.mcp.signInSettled(this.remoteNamed({ launch, server }).url);
  }

  public async trust({
    launch,
    questions,
    tools,
  }: StartTrustInput): Promise<number> {
    return (
      (await this.approve(this.askedOf(launch), questions)) +
      (await this.trustTools(launch.tools, tools))
    );
  }

  public async trustTask({
    launchScript,
    tools,
    questions,
    shown,
  }: TaskTrustInput): Promise<number> {
    return (
      (launchScript === null
        ? 0
        : await this.trustScript({ script: launchScript, questions })) +
      (await this.trustTools(tools, shown))
    );
  }

  public async prepareScript({
    flow,
    script,
    secrets,
  }: ScriptCheckInput): Promise<StartCheck> {
    const [questions, found] = await Promise.all([
      this.questionsOf(this.asked.unique([script])),
      this.flowSecrets.lookup({ flow, names: secrets }),
    ]);
    return {
      flow,
      refused: null,
      missing: [],
      questions,
      secrets: found,
      signIns: [],
      tools: null,
    };
  }

  public trustScript({ script, questions }: ScriptTrustInput): Promise<number> {
    return this.approve(this.asked.unique([script]), questions);
  }

  public async questionsOf(
    scripts: readonly FrozenScript[],
  ): Promise<StartQuestion[]> {
    const questions = await Promise.all(
      scripts.map((script) => this.questionOf(script)),
    );
    return questions.filter((question) => question !== null);
  }

  public async approve(
    scripts: readonly FrozenScript[],
    questions: readonly StartQuestion[],
  ): Promise<number> {
    const approved = await Promise.all(
      scripts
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

  public async check({ launch, withoutTools }: FlowCheckInput): Promise<void> {
    if (launch.refused !== null) {
      throw new FlowInputsRefusedException(launch.refused);
    }
    const { missing, questions, secrets, signIns, tools } =
      await this.prepare(launch);
    if (questions.length > 0) {
      throw new FlowScriptsNotTrustedException(
        "a script of the flow is not approved",
        { metadata: { scripts: questions.map(({ script }) => script) } },
      );
    }
    const untrusted = (tools?.questions ?? []).filter(
      ({ name }) =>
        !withoutTools.includes(name) || launch.tools?.needed.includes(name),
    );
    if (untrusted.length > 0) {
      throw new FlowScriptsNotTrustedException(
        "a tool of the flow is not approved",
        { metadata: { scripts: untrusted.map(({ script }) => script) } },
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
    const unsigned = signIns.filter(({ signedIn }) => !signedIn);
    if (unsigned.length > 0) {
      throw new FlowSignInMissingException(
        "an MCP server a step of the flow uses is not signed in",
        { metadata: { servers: unsigned.map(({ server }) => server) } },
      );
    }
  }

  public refuseUnread(unread: readonly UnreadScript[]): void {
    if (unread.length === 0) {
      return;
    }
    const metadata = { scripts: unread.map(({ path }) => path) };
    throw unread.some(({ missing }) => missing)
      ? new FlowScriptGoneException(
          "the task's branch does not have a script of the flow",
          { metadata },
        )
      : new FlowScriptUnreadableException(
          "a file the flow runs cannot be read",
          { metadata },
        );
  }

  private async toolsAsked(
    asked: LaunchTools | null,
  ): Promise<StartTools | null> {
    if (asked === null) {
      return null;
    }
    const [questions, found] = await Promise.all([
      this.tools.startQuestions(asked),
      this.tools.startSecrets(asked),
    ]);
    const secrets = found.filter(({ ready }) => !ready);
    return questions.length === 0 && secrets.length === 0
      ? null
      : {
          branch: asked.branch,
          questions,
          canLeaveOut: !questions.some(({ name }) =>
            asked.needed.includes(name),
          ),
          secrets,
        };
  }

  private async toolsAskedByHand(
    asked: LaunchTools | null,
  ): Promise<StartTools | null> {
    const questions =
      asked === null ? [] : await this.tools.startQuestions(asked);
    return asked === null || questions.length === 0
      ? null
      : { branch: asked.branch, questions, canLeaveOut: true, secrets: [] };
  }

  private trustTools(
    asked: LaunchTools | null,
    shown: readonly ShownTool[],
  ): Promise<number> {
    return asked === null || shown.length === 0
      ? Promise.resolve(0)
      : this.tools.trustShown(asked, shown);
  }

  private withRoles(
    questions: readonly StartQuestion[],
    launchScript: FrozenScript | null,
  ): StartQuestion[] {
    return questions.map((question) => ({
      ...question,
      role:
        question.root === launchScript?.root &&
        question.script === launchScript.path
          ? "launch"
          : "flow",
    }));
  }

  private playedOf(launch: FlowLaunch): SnapshotStep[] {
    return launch.flow.steps.flatMap((step) =>
      step.kind === "flow" ? [step, ...step.flow.steps] : [step],
    );
  }

  private agentsOf(launch: FlowLaunch): string[] {
    return this.playedOf(launch).flatMap((step) =>
      runsInSession(step) ? (this.agents.otherThanTask(step.agent) ?? []) : [],
    );
  }

  private askedOf(launch: FlowLaunch): FrozenScript[] {
    return this.asked.unique(
      [
        ...(launch.launchScript === null ? [] : [launch.launchScript]),
        ...this.asked.scriptsOf(launch.flow.steps),
        ...launch.suggestScripts,
      ],
      launch.serverScripts,
    );
  }

  private secretsOf(launch: FlowLaunch): string[] {
    return [
      ...new Set(
        this.playedOf(launch).flatMap((step) => {
          if (step.kind === "script") {
            return step.secrets;
          }
          return step.kind === "skill"
            ? step.mcp.flatMap((server) =>
                server.kind === "local" ? server.secrets : [],
              )
            : [];
        }),
      ),
    ];
  }

  private remotesOf(launch: FlowLaunch): RemoteServer[] {
    const byUrl = new Map<string, RemoteServer>();
    for (const step of this.playedOf(launch)) {
      for (const server of step.kind === "skill" ? step.mcp : []) {
        if (server.kind === "remote" && !byUrl.has(server.url)) {
          byUrl.set(server.url, server);
        }
      }
    }
    return [...byUrl.values()];
  }

  private remoteNamed({ launch, server }: StartSignInInput): RemoteServer {
    const found =
      launch === null
        ? null
        : (this.remotesOf(launch).find(({ name }) => name === server) ?? null);
    if (found === null) {
      throw new ArgumentInvalidException(
        "no step of the flow uses this MCP server",
        { metadata: { server } },
      );
    }
    return found;
  }

  private async questionOf(
    script: FrozenScript,
  ): Promise<StartQuestion | null> {
    const { question } = await this.trusts.check({
      root: script.root,
      script: script.path,
      content: script.content,
    });
    return question === null
      ? null
      : {
          role: "flow",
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
