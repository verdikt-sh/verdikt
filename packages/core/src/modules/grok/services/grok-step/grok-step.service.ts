import { Inject, Injectable } from "@nestjs/common";
import type { AgentUnattendedRun } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { AgentCannotPlayStepException } from "@repo/core/modules/agent-provider/domain/agent/agent.exceptions";
import {
  GROK_PORT,
  type GrokConversationPlace,
  type GrokPort,
} from "@repo/core/modules/grok/adapters/grok/grok.port";
import { serversFolderIn } from "@repo/core/modules/grok/domain/grok-agent/grok-conversation.catalog";
import { GrokStartDomainService } from "@repo/core/modules/grok/domain/services/grok-start/grok-start.domain-service";
import { GrokHomeService } from "@repo/core/modules/grok/services/grok-home/grok-home.service";

type Conversation = AgentUnattendedRun["conversation"];

const NO_SERVERS = JSON.stringify({ mcpServers: {} });

const START_AFRESH = "give this step session: new";

@Injectable()
export class GrokStepService {
  public constructor(
    @Inject(GROK_PORT) private readonly port: GrokPort,
    private readonly home: GrokHomeService,
    private readonly starts: GrokStartDomainService,
  ) {}

  public async requireSandbox(run: AgentUnattendedRun): Promise<void> {
    const place = await this.earlierPlaceOf(run.conversation);
    const sandbox = this.starts.sandboxOf(run);
    const first = place?.sandbox ?? null;
    if (first !== null && first !== sandbox) {
      throw new AgentCannotPlayStepException(
        `Grok keeps a conversation in the sandbox it started in, ${first}, and this step needs ${sandbox}: ${START_AFRESH}.`,
      );
    }
  }

  public async serversFolderOf(
    executable: string,
    {
      conversation,
      mcpConfig,
    }: Pick<AgentUnattendedRun, "conversation" | "mcpConfig">,
  ): Promise<string | null> {
    const root = serversFolderIn(await this.port.realFolder(this.home.path()));
    const isNew = conversation.kind === "new";
    const name = isNew
      ? conversation.id
      : await this.serversNameOf(conversation, root);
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
    if ((await this.port.isTrusted(executable, root)) !== true) {
      throw new AgentCannotPlayStepException(
        `Grok reads the MCP servers of a step only in a folder you trust. Once, in a terminal, run cd "${root}" && grok --trust, close Grok, then retry the step.`,
      );
    }
    return folder;
  }

  public async refusalIn(
    folder: string,
    {
      executable,
      conversation,
    }: { executable: string; conversation: Conversation },
  ): Promise<string | null> {
    const place = await this.earlierPlaceOf(conversation);
    if (
      place !== null &&
      place.folder !== (await this.port.realFolder(folder))
    ) {
      return `Grok keeps a conversation in the folder it started in, ${place.folder}, and this step runs in another one: ${START_AFRESH}.`;
    }
    return conversation.kind === "fork" &&
      (await this.port.isTrusted(executable, folder)) !== true
      ? `Grok tells Verdikt about a forked conversation only in a folder you trust. Run grok --trust once in the main folder of the repository, then retry the step, or ${START_AFRESH}.`
      : null;
  }

  private async serversNameOf(
    conversation: Conversation,
    root: string,
  ): Promise<string | null> {
    const place = await this.earlierPlaceOf(conversation);
    const added =
      place?.addedFolders.find((folder) => folder.startsWith(`${root}/`)) ??
      null;
    return added === null ? null : added.slice(root.length + 1);
  }

  private earlierPlaceOf(
    conversation: Conversation,
  ): Promise<GrokConversationPlace | null> {
    const id =
      conversation.kind === "fork"
        ? conversation.from
        : conversation.kind === "resume"
          ? conversation.id
          : null;
    return id === null
      ? Promise.resolve(null)
      : this.port.conversationPlace(this.home.path(), id);
  }
}
