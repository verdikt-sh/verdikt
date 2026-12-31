import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  AgentProviderService,
  type MissingAgent,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  type FoundSecret,
  FlowSecretService,
} from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  FlowAgentsMissingException,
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
import type { ShownFlowTrust } from "@repo/core/modules/flow/domain/flow/tool-trust.types";
import type { UnreadScript } from "@repo/core/modules/flow/domain/flow/unread-script.types";
import {
  AskedScriptsDomainService,
  type ReceivingScript,
} from "@repo/core/modules/flow/domain/services/asked-scripts/asked-scripts.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import type { StartedLaunch } from "@repo/core/modules/flow/services/flow-start-check/flow-start.types";
import {
  type StartFlowTrust,
  FlowToolTrustService,
} from "@repo/core/modules/flow/services/flow-tool-trust/flow-tool-trust.service";
import {
  type StartTools,
  StartToolsService,
} from "@repo/core/modules/flow/services/start-tools/start-tools.service";
import {
  type McpServer,
  McpServerService,
  type McpSignInStart,
} from "@repo/core/modules/mcp-server/mcp-server.service";
import type { SessionPermissionMode } from "@repo/core/modules/session/session.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import type { ShownTool } from "@repo/core/modules/tool/tool.service";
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

export interface TaskStartInput {
  agent: string | null;
  launchScript: FrozenScript | null;
  tools: LaunchTools | null;
}

export interface StartCheck {
  flow: string | null;
  refused: string | null;
  refusedOutside: boolean;
  missing: string[];
  missingAgents: MissingAgent[];
  questions: StartQuestion[];
  secrets: StartSecret[];
  signIns: StartSignIn[];
  tools: StartTools | null;
  flowTrusts: StartFlowTrust[];
}

export interface PreparedStart extends StartCheck {
  permissionMode: SessionPermissionMode | null;
}

export interface StartTrustInput {
  launch: FlowLaunch;
  questions: readonly StartQuestion[];
  tools: readonly ShownTool[];
  flowTrusts: readonly ShownFlowTrust[];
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
  secrets: readonly string[];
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
    private readonly overrides: ItemOverrideDomainService,
    private readonly providers: AgentProviderService,
    private readonly startTools: StartToolsService,
    private readonly toolTrusts: FlowToolTrustService,
  ) {}

  public async prepareTask({
    agent,
    launchScript,
    tools,
  }: TaskStartInput): Promise<PreparedStart> {
    return {
      flow: null,
      permissionMode: null,
      refused: null,
      refusedOutside: false,
      missing: [],
      missingAgents: await this.providers.missing([
        agent ?? (await this.providers.defaultAgent()),
      ]),
      questions: this.withRoles(
        await this.questionsOf(
          this.asked.unique(
            this.asked.withoutSecrets(
              launchScript === null ? [] : [launchScript],
            ),
          ),
        ),
        launchScript,
      ),
      secrets: [],
      signIns: [],
      tools: await this.startTools.askedByHand(tools),
      flowTrusts: [],
    };
  }

  public async prepare(launch: FlowLaunch): Promise<PreparedStart> {
    this.refuseUnread(launch.unread);
    const [missing, missingAgents, questions, secrets, signIns, tools] =
      await Promise.all([
        this.shell.missing([
          ...launch.requires,
          ...this.playedOf(launch).flatMap((step) =>
            step.kind === "flow" ? step.flow.requires : [],
          ),
        ]),
        this.providers.missing(this.overrides.agentsOf(launch.flow)),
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
        this.startTools.askedAt(launch),
      ]);
    return {
      flow: launch.flow.name,
      permissionMode: launch.permissionMode,
      refused: launch.refused,
      refusedOutside: launch.refusedOutside,
      missing,
      missingAgents,
      questions: this.withRoles(questions, launch.launchScript),
      secrets,
      signIns,
      tools,
      flowTrusts: this.toolTrusts.questionsIn(launch),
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
    flowTrusts,
  }: StartTrustInput): Promise<number> {
    return (
      (await this.approve(this.askedOf(launch), questions)) +
      (await this.startTools.trust(launch.trusts.asked, tools)) +
      (await this.toolTrusts.approve(launch, flowTrusts))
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
        : await this.trustScript({
            script: launchScript,
            secrets: [],
            questions,
          })) + (await this.startTools.trust(tools, shown))
    );
  }

  public async prepareScript({
    flow,
    script,
    secrets,
  }: ScriptCheckInput): Promise<StartCheck> {
    const [questions, found] = await Promise.all([
      this.questionsOf(this.asked.unique([{ ...script, secrets }])),
      this.flowSecrets.lookup({ flow, names: secrets }),
    ]);
    return {
      flow,
      refused: null,
      refusedOutside: false,
      missing: [],
      missingAgents: [],
      questions,
      secrets: found,
      signIns: [],
      tools: null,
      flowTrusts: [],
    };
  }

  public trustScript({
    script,
    secrets,
    questions,
  }: ScriptTrustInput): Promise<number> {
    return this.approve(this.asked.unique([{ ...script, secrets }]), questions);
  }

  public async questionsOf(
    scripts: readonly ReceivingScript[],
  ): Promise<StartQuestion[]> {
    const questions = await Promise.all(
      scripts.map((script) => this.questionOf(script)),
    );
    return questions.filter((question) => question !== null);
  }

  public async approve(
    scripts: readonly ReceivingScript[],
    questions: readonly StartQuestion[],
  ): Promise<number> {
    const approved = await Promise.all(
      scripts
        .map((script) => ({
          script,
          fingerprint: this.trusts.approvalFingerprintOf(script),
        }))
        .filter(({ script, fingerprint }) =>
          questions.some(
            (question) =>
              question.root === script.root &&
              question.script === script.path &&
              question.fingerprint === fingerprint,
          ),
        )
        .map(({ script, fingerprint }) =>
          this.trusts.approve({
            root: script.root,
            script: script.path,
            content: script.content,
            secrets: script.secrets,
            fingerprint,
          }),
        ),
    );
    return approved.filter((answer) => answer.question === null).length;
  }

  public async check({
    launch,
    withoutTools,
    askToolsOf,
  }: StartedLaunch): Promise<FlowLaunch> {
    if (launch.refused !== null) {
      throw new FlowInputsRefusedException(launch.refused);
    }
    const { missing, missingAgents, questions, secrets, signIns, tools } =
      await this.prepare(launch);
    if (questions.length > 0) {
      throw new FlowScriptsNotTrustedException(
        "a script of the flow is not approved",
        { metadata: { scripts: questions.map(({ script }) => script) } },
      );
    }
    const settled = this.toolTrusts.settled(launch, askToolsOf);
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
    if (missingAgents.length > 0) {
      throw new FlowAgentsMissingException(
        "an agent a step of the flow names is not installed",
        { metadata: { agents: missingAgents.map(({ label }) => label) } },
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
    return settled;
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

  private askedOf(launch: FlowLaunch): ReceivingScript[] {
    return this.asked.unique(
      [
        ...this.asked.withoutSecrets(
          launch.launchScript === null ? [] : [launch.launchScript],
        ),
        ...this.asked.scriptsOf(launch.flow.steps),
        ...this.asked.withoutSecrets(launch.suggestScripts),
      ],
      this.asked.withoutSecrets(launch.serverScripts),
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
    script: ReceivingScript,
  ): Promise<StartQuestion | null> {
    const { question } = await this.trusts.check({
      root: script.root,
      script: script.path,
      content: script.content,
      secrets: script.secrets,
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
