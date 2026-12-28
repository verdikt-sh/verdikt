import { join } from "node:path";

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
  CODEX_CLI_PORT,
  type CodexCliPort,
  type CodexHook,
  type CodexHookTrust,
  type CodexSettings,
  type CodexListedModel,
  type CodexSkill,
} from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.port";
import {
  CODEX_PORT,
  type CodexPort,
} from "@repo/core/modules/codex/adapters/codex/codex.port";
import { CODEX_AGENT } from "@repo/core/modules/codex/domain/codex-agent/codex-agent.catalog";
import { CodexSpeedDomainService } from "@repo/core/modules/codex/domain/services/codex-speed/codex-speed.domain-service";
import { CodexHomeService } from "@repo/core/modules/codex/services/codex-home/codex-home.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

const COMMAND = CODEX_AGENT.command;

const VERSION_TIMEOUT_MS = 2000;

const PROJECT_SKILL = "repo";

const VERSION = /\d+\.\d+\.\d+\S*/u;

const SETTINGS_FILE = "config.toml";

const OWN_MODEL: AgentModel = {
  value: AGENT_DEFAULT_MODEL,
  displayName: "Default",
  description: "The model of your Codex settings",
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

function skillOf({ name, description, scope, file }: CodexSkill): AgentSkill {
  return {
    name,
    description,
    level: scope === PROJECT_SKILL ? "project" : "personal",
    file,
  };
}

@Injectable()
export class CodexInstallationService {
  private version: Kept<string> | null = null;
  private models: Kept<readonly CodexListedModel[]> | null = null;
  private trust: Kept<Promise<readonly CodexHookTrust[] | null>> | null = null;
  private settings: Kept<CodexSettings> | null = null;

  private readonly skills = new Map<
    string,
    Promise<readonly AgentSkill[] | null>
  >();

  public constructor(
    @Inject(CODEX_PORT) private readonly port: CodexPort,
    @Inject(CODEX_CLI_PORT) private readonly cli: CodexCliPort,
    private readonly shellEnvironment: ShellEnvironmentService,
    private readonly home: CodexHomeService,
    private readonly speeds: CodexSpeedDomainService,
  ) {}

  public locate(): Promise<string | null> {
    return this.shellEnvironment.locate(COMMAND);
  }

  public async find(): Promise<AgentInstallation | null> {
    const path = await this.locate();
    if (path === null) {
      return null;
    }
    return { path, version: await this.versionOf(path) };
  }

  public async list(fresh: boolean): Promise<AgentModelList> {
    const path = fresh ? await this.locate() : null;
    const listed =
      path === null ? (this.models?.value ?? null) : await this.modelsOf(path);
    return {
      models: [
        OWN_MODEL,
        ...(listed ?? this.models?.value ?? []).map((model) =>
          this.modelOf(model),
        ),
      ],
      complete: listed !== null,
      hooksOff: false,
    };
  }

  public async modelsOf(
    path: string,
  ): Promise<readonly CodexListedModel[] | null> {
    const stamp = await this.port.stamp(path);
    if (this.models?.stamp === stamp) {
      return this.models.value;
    }
    const value = await this.cli.listedModels(path);
    if (value === null) {
      return null;
    }
    this.models = stamp === null ? null : { stamp, value };
    return value;
  }

  public modelOf(listed: CodexListedModel): AgentModel {
    return {
      ...OWN_MODEL,
      value: listed.slug,
      displayName: listed.displayName,
      description: listed.description,
      effortLevels: AGENT_EFFORTS.filter((effort) =>
        listed.efforts.includes(effort),
      ),
      supportsFastMode: this.speeds.isFastModel(listed),
      isDefault: false,
    };
  }

  public async trustOf(
    path: string,
    hooks: readonly CodexHook[],
  ): Promise<readonly CodexHookTrust[] | null> {
    const stamp = JSON.stringify([await this.port.stamp(path), hooks]);
    if (this.trust?.stamp === stamp) {
      return this.trust.value;
    }
    const reading: Kept<Promise<readonly CodexHookTrust[] | null>> = {
      stamp,
      value: this.cli.trustOf(path, hooks),
    };
    this.trust = reading;
    const trust = await reading.value;
    if (trust === null && this.trust === reading) {
      this.trust = null;
    }
    return trust;
  }

  public async settingsOf(path: string): Promise<CodexSettings | null> {
    const stamp = await this.settingsStamp(path);
    if (this.settings?.stamp === stamp) {
      return this.settings.value;
    }
    const value = await this.cli.ownSettings(path);
    if (value !== null) {
      this.settings = { stamp, value };
    }
    return value;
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
    const signedIn = path === null ? null : await this.cli.isSignedIn(path);
    if (signedIn === null) {
      return "unknown";
    }
    return signedIn ? "signed-in" : "signed-out";
  }

  private async settingsStamp(path: string): Promise<string> {
    const stamps = await Promise.all([
      this.port.stamp(path),
      this.port.stamp(join(this.home.path(), SETTINGS_FILE)),
    ]);
    return JSON.stringify(stamps);
  }

  private async readSkills(
    folder: string,
  ): Promise<readonly AgentSkill[] | null> {
    const path = await this.locate();
    const listed =
      path === null ? [] : await this.cli.listedSkills(path, folder);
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
    if (this.version?.stamp === stamp) {
      return this.version.value;
    }
    const printed = await this.port.printedVersion(path, {
      timeoutMs: VERSION_TIMEOUT_MS,
    });
    const value = printed?.match(VERSION)?.[0] ?? null;
    if (value !== null && stamp !== null) {
      this.version = { stamp, value };
    }
    return value;
  }
}
