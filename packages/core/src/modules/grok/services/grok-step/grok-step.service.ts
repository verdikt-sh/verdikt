import { Inject, Injectable } from "@nestjs/common";
import type {
  AgentStart,
  AgentStartConversation,
  SessionPlace,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { AgentCannotPlayStepException } from "@repo/core/modules/agent-provider/domain/agent/agent.exceptions";
import {
  GROK_PORT,
  type GrokConversationPlace,
  type GrokPort,
} from "@repo/core/modules/grok/adapters/grok/grok.port";
import {
  LOCKED_SANDBOX,
  NO_SANDBOX,
  serversFolderIn,
} from "@repo/core/modules/grok/domain/grok-agent/grok-conversation.catalog";
import { GrokHomeService } from "@repo/core/modules/grok/services/grok-home/grok-home.service";

type EarlierConversation = Pick<AgentStart, "accountEnv" | "conversation">;

const NO_SERVERS = JSON.stringify({ mcpServers: {} });

const TRUST_WAIT_MS = 3000;
const STEP_TRUST_WAIT_MS = 20_000;

const TRUST_UNREAD =
  "Grok did not say whether it trusts the folder of this step, so the step did not start: retry the step.";

const START_AFRESH = "give this step session: new";

@Injectable()
export class GrokStepService {
  public constructor(
    @Inject(GROK_PORT) private readonly port: GrokPort,
    private readonly home: GrokHomeService,
  ) {}

  public async requireSandbox(start: AgentStart): Promise<void> {
    const place = await this.earlierPlaceOf(start);
    const first = place?.sandbox ?? null;
    const needed = start.lockedFolder === null ? NO_SANDBOX : LOCKED_SANDBOX;
    if (
      first !== null &&
      (first === LOCKED_SANDBOX) !== (needed === LOCKED_SANDBOX)
    ) {
      throw new AgentCannotPlayStepException(
        `Grok keeps a conversation in the sandbox it started in, ${first}, and this step needs ${needed}: ${START_AFRESH}.`,
      );
    }
  }

  public async serversFolderOf(
    executable: string,
    {
      accountEnv,
      conversation,
      mcpConfig,
      playsStepPrompt,
    }: Pick<
      AgentStart,
      "accountEnv" | "conversation" | "mcpConfig" | "playsStepPrompt"
    >,
  ): Promise<string | null> {
    const root = serversFolderIn(await this.port.realFolder(this.home.path()));
    const isNew = conversation.kind === "new";
    const name = isNew
      ? conversation.id
      : await this.serversNameOf({ accountEnv, conversation }, root);
    if (mcpConfig === null) {
      return isNew || name === null
        ? null
        : this.port.keepServers({ root, name, config: NO_SERVERS });
    }
    if (name === null) {
      throw new AgentCannotPlayStepException(
        `Grok gives MCP servers only to a conversation that had some from its start: give the step this conversation starts in an mcp: too, or ${START_AFRESH}.`,
      );
    }
    const folder = await this.port.keepServers({
      root,
      name,
      config: mcpConfig,
    });
    const isTrusted = await this.port.isTrusted(executable, {
      folder: root,
      timeoutMs: playsStepPrompt ? STEP_TRUST_WAIT_MS : TRUST_WAIT_MS,
      env: accountEnv,
    });
    if (isTrusted === null) {
      throw new AgentCannotPlayStepException(
        "Grok did not say whether it trusts the folder of the MCP servers of this step, so the step did not start: retry the step.",
      );
    }
    if (!isTrusted) {
      throw new AgentCannotPlayStepException(
        `Once, in a terminal, run cd "${root}" && grok --trust, close Grok, then retry the step. Grok reads the MCP servers of a step only in a folder you trust.`,
      );
    }
    return folder;
  }

  public async refusalIn(
    { folder, accountEnv }: SessionPlace,
    {
      executable,
      conversation,
    }: { executable: string; conversation: AgentStartConversation },
  ): Promise<string | null> {
    const place = await this.earlierPlaceOf({ accountEnv, conversation });
    if (
      place !== null &&
      place.folder !== (await this.port.realFolder(folder))
    ) {
      return `Give this step session: new. Grok keeps a conversation in the folder it started in, ${place.folder}, and this step runs in another one.`;
    }
    const isTrusted = await this.port.isTrusted(executable, {
      folder,
      timeoutMs: STEP_TRUST_WAIT_MS,
      env: accountEnv,
    });
    if (isTrusted === null) {
      return TRUST_UNREAD;
    }
    return isTrusted
      ? null
      : "Run grok --trust once in the main folder of the repository, close Grok, then retry the step. Grok asks whether you trust this folder before it starts, so this step did not start.";
  }

  private async serversNameOf(
    earlier: EarlierConversation,
    root: string,
  ): Promise<string | null> {
    const place = await this.earlierPlaceOf(earlier);
    const added =
      place?.addedFolders.find((folder) => folder.startsWith(`${root}/`)) ??
      null;
    return added === null ? null : added.slice(root.length + 1);
  }

  private earlierPlaceOf({
    accountEnv,
    conversation,
  }: EarlierConversation): Promise<GrokConversationPlace | null> {
    const id =
      conversation.kind === "fork"
        ? conversation.from
        : conversation.kind === "resume"
          ? conversation.id
          : null;
    return id === null
      ? Promise.resolve(null)
      : this.port.conversationPlace(this.home.path(accountEnv), id);
  }
}
