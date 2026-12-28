import { Inject, Injectable } from "@nestjs/common";
import type {
  AgentInstallation,
  AgentModel,
  AgentModelList,
  AgentSignInState,
  AgentSkill,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  AGENT_DEFAULT_MODEL,
  AGENT_EFFORTS,
} from "@repo/core/modules/agent-provider/agent-provider.service";
import {
  GROK_PORT,
  type GrokListedModel,
  type GrokPort,
  type GrokSkill,
} from "@repo/core/modules/grok/adapters/grok/grok.port";
import { GROK_AGENT } from "@repo/core/modules/grok/domain/grok-agent/grok-agent.catalog";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

const PROJECT_SKILL = "project";

const VERSION = /\d+\.\d+\.\d+\S*/u;

const OWN_MODEL: AgentModel = {
  value: AGENT_DEFAULT_MODEL,
  displayName: "Default",
  description: "The model of your Grok settings",
  effortLevels: [],
  supportsFastMode: false,
  isDefault: true,
  disabled: false,
  version: null,
  older: false,
  resolvedModel: null,
};

interface Kept<T> {
  stamp: string;
  value: T;
}

function modelOf(listed: GrokListedModel): AgentModel {
  return {
    ...OWN_MODEL,
    value: listed.id,
    displayName: listed.name,
    description: listed.description,
    effortLevels: AGENT_EFFORTS.filter((effort) =>
      listed.efforts.includes(effort),
    ),
    isDefault: false,
  };
}

function skillOf({ name, description, source, file }: GrokSkill): AgentSkill {
  return {
    name,
    description,
    level: source === PROJECT_SKILL ? "project" : "personal",
    file,
  };
}

@Injectable()
export class GrokInstallationService {
  private version: Kept<string> | null = null;
  private models: readonly AgentModel[] | null = null;

  private readonly skills = new Map<
    string,
    Promise<readonly AgentSkill[] | null>
  >();

  public constructor(
    @Inject(GROK_PORT) private readonly port: GrokPort,
    private readonly shellEnvironment: ShellEnvironmentService,
  ) {}

  public locate(): Promise<string | null> {
    return this.shellEnvironment.locate(GROK_AGENT.command);
  }

  public async find(): Promise<AgentInstallation | null> {
    const path = await this.locate();
    return path === null ? null : { path, version: await this.versionOf(path) };
  }

  public async list(fresh: boolean): Promise<AgentModelList> {
    const path = fresh ? await this.locate() : null;
    const listed = path === null ? this.models : await this.read(path);
    return {
      models: [OWN_MODEL, ...(listed ?? this.models ?? [])],
      complete: listed !== null,
      hooksOff: false,
    };
  }

  public async modelsOf(path: string): Promise<readonly AgentModel[] | null> {
    return this.models ?? (await this.read(path));
  }

  public skillsIn(folder: string): Promise<readonly AgentSkill[] | null> {
    const running = this.skills.get(folder);
    if (running !== undefined) {
      return running;
    }
    const reading = this.readSkills(folder).finally(() =>
      this.skills.delete(folder),
    );
    this.skills.set(folder, reading);
    return reading;
  }

  public async signInState(): Promise<AgentSignInState> {
    const path = await this.locate();
    const signedIn = path === null ? null : await this.port.isSignedIn(path);
    if (signedIn === null) {
      return "unknown";
    }
    return signedIn ? "signed-in" : "signed-out";
  }

  private async read(path: string): Promise<readonly AgentModel[] | null> {
    const listed = await this.port.listedModels(path);
    if (listed === null) {
      return null;
    }
    this.models = listed
      .filter(({ id }) => id !== AGENT_DEFAULT_MODEL)
      .map(modelOf);
    return this.models;
  }

  private async readSkills(
    folder: string,
  ): Promise<readonly AgentSkill[] | null> {
    const path = await this.locate();
    const listed =
      path === null ? [] : await this.port.listedSkills(path, folder);
    return (
      listed
        ?.filter(
          ({ name }, at) => listed.findIndex((one) => one.name === name) === at,
        )
        .map(skillOf) ?? null
    );
  }

  private async versionOf(path: string): Promise<string | null> {
    const stamp = await this.port.stamp(path);
    if (stamp !== null && this.version?.stamp === stamp) {
      return this.version.value;
    }
    const printed = await this.port.printedVersion(path);
    const value = printed?.match(VERSION)?.[0] ?? null;
    if (value !== null && stamp !== null) {
      this.version = { stamp, value };
    }
    return value;
  }
}
