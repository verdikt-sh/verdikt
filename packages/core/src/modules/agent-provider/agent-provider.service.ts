import { Inject, Injectable } from "@nestjs/common";
import {
  AGENT_PROVIDERS,
  type AgentCost,
  type AgentEvent,
  type AgentPrint,
  type AgentProviderPort,
  type AgentSessions,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import type { AgentCapability } from "@repo/core/modules/agent-provider/domain/agent/agent-capability.types";
import {
  AgentNotSetUpException,
  AgentWithoutCommandException,
  AgentWithoutSessionsException,
} from "@repo/core/modules/agent-provider/domain/agent/agent.exceptions";
import { DefaultAgentService } from "@repo/core/modules/agent-provider/services/default-agent/default-agent.service";

export { AgentSkillsUnreadException } from "@repo/core/modules/agent-provider/domain/agent/agent.exceptions";

export {
  AGENT_COMMAND_VARIABLE,
  AGENT_DEFAULT_MODEL,
  AGENT_DESCRIPTIONS,
  AGENT_EFFORTS,
  eventNamesIn,
  keepsOwnPreferences,
  NO_HOOK_FACTS,
  PROJECT_SKILLS_FOLDER,
  SKILL_FILES_AGENT,
  TOKEN_SOURCE_LINES_AT_ONCE,
} from "@repo/core/modules/agent-provider/domain/agent/agent.catalog";

export { promptWithStepInstructionOf } from "@repo/core/modules/agent-provider/domain/agent/agent-start.catalog";

export type {
  AgentCost,
  AgentEvent,
  AgentConversation,
  CarriedConversation,
  SessionPlace,
  AgentInstallation,
  AgentLaunch,
  AgentModel,
  AgentPrint,
  AgentProviderPort,
  AgentReport,
  AgentSessionLaunch,
  AgentSessions,
  AgentSkill,
  AgentSkills,
  AgentStart,
  AgentStatus,
  HookFacts,
  ReadyAgent,
  SkillFolderOptions,
  UnhookedReport,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";

export interface MissingAgent {
  id: string;
  label: string;
  installCommand: string | null;
}

export type AgentPrinter = Pick<AgentProviderPort, "description"> & {
  print: AgentPrint;
};

function playsSteps(sessions: AgentSessions | null): boolean {
  return (
    sessions !== null &&
    sessions.status !== null &&
    sessions.commandDoor !== null
  );
}

const CAPABILITIES: readonly AgentCapability[] = [
  "sessions",
  "models",
  "status",
  "steps",
  "resume",
  "locks-folder",
  "command",
  "skills",
  "accounts",
  "sign-in",
  "print",
  "cost",
];

@Injectable()
export class AgentProviderService {
  public constructor(
    @Inject(AGENT_PROVIDERS)
    private readonly providers: readonly AgentProviderPort[],
    private readonly defaults: DefaultAgentService,
  ) {}

  public defaultAgent(): Promise<string> {
    return this.defaults.read();
  }

  public all(): readonly AgentProviderPort[] {
    return this.providers;
  }

  public find(id: string): AgentProviderPort | null {
    return (
      this.providers.find(({ description }) => description.id === id) ?? null
    );
  }

  public get(id: string): AgentProviderPort {
    const agent = this.find(id);
    if (agent === null) {
      throw new AgentNotSetUpException("no agent of this app has this id", {
        metadata: { agent: id },
      });
    }
    return agent;
  }

  public sessionsOf(id: string): AgentSessions {
    const { sessions } = this.get(id);
    if (sessions === null) {
      throw new AgentWithoutSessionsException("this agent holds no session", {
        metadata: { agent: id },
      });
    }
    return sessions;
  }

  public playsSteps(id: string): boolean {
    return playsSteps(this.get(id).sessions);
  }

  public requireSessions(id: string): void {
    this.sessionsOf(id);
  }

  public requireCommand(id: string): void {
    if (this.sessionsOf(id).commandDoor === null) {
      throw new AgentWithoutCommandException(
        "a session of this agent cannot run the command",
        { metadata: { agent: id } },
      );
    }
  }

  public async missing(ids: readonly string[]): Promise<MissingAgent[]> {
    const looked = await Promise.all(
      [...new Set(ids)].map(async (id) => {
        const agent = this.find(id);
        const found = agent === null ? null : await agent.find();
        return found === null
          ? {
              id,
              label: agent?.description.label ?? id,
              installCommand: agent?.description.installCommand ?? null,
            }
          : null;
      }),
    );
    return looked.filter((agent) => agent !== null);
  }

  public capabilitiesOf({
    description,
    models,
    sessions,
    signIn,
    print,
    cost,
  }: AgentProviderPort): AgentCapability[] {
    const has: Readonly<Record<AgentCapability, boolean>> = {
      sessions: sessions !== null,
      models: models !== null,
      status: sessions !== null && sessions.status !== null,
      steps: playsSteps(sessions),
      resume: sessions?.resumes ?? false,
      "locks-folder": sessions?.locksFolder ?? false,
      command: (sessions?.commandDoor ?? null) !== null,
      skills: sessions !== null && sessions.skills !== null,
      accounts: description.accounts,
      "sign-in": signIn !== null,
      print: print !== null,
      cost: cost !== null,
    };
    return CAPABILITIES.filter((capability) => has[capability]);
  }

  public costOf(id: string): AgentCost | null {
    return this.find(id)?.cost ?? null;
  }

  public eventNamesOf(events: readonly AgentEvent[]): string[] {
    return [
      ...new Set(
        this.providers.flatMap(({ sessions }) =>
          events.flatMap((event) => sessions?.status?.namesOf(event) ?? []),
        ),
      ),
    ];
  }

  public async printer(): Promise<AgentPrinter | null> {
    const [byDefault, found] = await Promise.all([
      this.defaults.read(),
      Promise.all(
        this.providers.map(async (agent) => {
          const { description, print } = agent;
          return print === null || (await agent.find()) === null
            ? null
            : { description, print };
        }),
      ),
    ]);
    const printers = found.filter((printer) => printer !== null);
    return (
      printers.find(({ description }) => description.id === byDefault) ??
      printers[0] ??
      null
    );
  }
}
