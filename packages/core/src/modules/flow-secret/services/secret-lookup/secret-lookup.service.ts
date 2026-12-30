import { Inject, Injectable } from "@nestjs/common";
import {
  ENV_FILE_PORT,
  type EnvFilePort,
  type EnvFileRead,
} from "@repo/core/modules/flow-secret/adapters/env-file/env-file.port";
import type { SecretReader } from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
import { SecretShelfDomainService } from "@repo/core/modules/flow-secret/domain/services/secret-shelf/secret-shelf.domain-service";
import { SecretMaskService } from "@repo/core/modules/flow-secret/services/secret-mask/secret-mask.service";
import {
  SecretShelfKeepService,
  type Shelved,
} from "@repo/core/modules/flow-secret/services/secret-shelf-keep/secret-shelf-keep.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export type SecretLookup =
  | "device"
  | "shell"
  | "env-file"
  | "limited"
  | "missing"
  | "unreadable";

export type SecretSpace =
  | { taskId: string | null }
  | { space: string | null }
  | { common: true };

export interface SecretRequest {
  from: SecretSpace;
  flow: string;
  names: readonly string[];
}

export interface ToolSecretRequest {
  from: SecretSpace;
  tool: string;
  repoRoot: string | null;
  names: readonly string[];
}

export interface SpaceRequest {
  space: string | null;
  names: readonly string[];
}

export interface ResolvedSecret {
  name: string;
  found: SecretLookup;
  value: string | null;
}

export interface ToolSecrets {
  resolved: ResolvedSecret[];
  envFileUnreadable: boolean;
}

export interface FoundSecret {
  name: string;
  found: SecretLookup;
  ready: boolean;
}

const FOUND_FOR_A_RUN: Record<SecretLookup, boolean> = {
  device: true,
  shell: true,
  "env-file": true,
  limited: false,
  missing: false,
  unreadable: false,
};

@Injectable()
export class SecretLookupService {
  public foundIn(resolved: readonly ResolvedSecret[]): FoundSecret[] {
    return resolved.map(({ name, found }) => ({
      name,
      found,
      ready: FOUND_FOR_A_RUN[found],
    }));
  }

  public constructor(
    private readonly keeper: SecretShelfKeepService,
    private readonly shelves: SecretShelfDomainService,
    private readonly shell: ShellEnvironmentService,
    @Inject(ENV_FILE_PORT) private readonly envFile: EnvFilePort,
    private readonly masks: SecretMaskService,
  ) {}

  public forFlow(
    shelved: Shelved,
    { space, flow, names }: SpaceRequest & { flow: string },
  ): ResolvedSecret[] {
    const kept = this.onDevice(shelved, {
      space,
      names,
      reader: { kind: "flow", name: flow },
    });
    const values = this.fromShell(this.toFindElsewhere(kept));
    return this.completed(kept, { found: "shell", values });
  }

  public async forTool(
    shelved: Shelved,
    {
      space,
      tool,
      repoRoot,
      names,
    }: SpaceRequest & { tool: string; repoRoot: string | null },
  ): Promise<ToolSecrets> {
    const kept = this.onDevice(shelved, {
      space,
      names,
      reader: { kind: "tool", name: tool },
    });
    const wanted = this.toFindElsewhere(kept);
    const read: EnvFileRead =
      repoRoot === null || wanted.length === 0
        ? { state: "absent" }
        : await this.envFile.read(repoRoot);
    const values = new Map<string, string>();
    for (const name of wanted) {
      const value = read.state === "read" ? (read.values.get(name) ?? "") : "";
      if (value !== "") {
        values.set(name, value);
      }
    }
    this.masks.keepEnvFile(values);
    return {
      resolved: this.completed(kept, { found: "env-file", values }),
      envFileUnreadable: read.state === "unreadable",
    };
  }

  public fromShell(names: readonly string[]): Map<string, string> {
    const shell = this.shell.agentEnvironment({});
    const values = new Map<string, string>();
    for (const name of names) {
      const value = shell[name] ?? "";
      if (value !== "") {
        this.masks.keepShell(name, value);
        values.set(name, value);
      }
    }
    return values;
  }

  private onDevice(
    shelved: Shelved,
    { space, names, reader }: SpaceRequest & { reader: SecretReader },
  ): ResolvedSecret[] {
    const shelf = this.keeper.shelfOf(shelved);
    return names.map((name) => {
      const access = this.shelves.accessOf(shelf, { space, name, reader });
      if (access === "kept") {
        const value =
          this.shelves.readable(shelf, { space, name })?.value ?? null;
        return { name, found: "device", value };
      }
      if (shelved.state === "unreadable") {
        return { name, found: "unreadable", value: null };
      }
      const found = access === "limited" ? "limited" : "missing";
      return { name, found, value: null };
    });
  }

  private toFindElsewhere(kept: readonly ResolvedSecret[]): string[] {
    return kept
      .filter(({ found }) => found === "limited" || found === "missing")
      .map(({ name }) => name);
  }

  private completed(
    kept: readonly ResolvedSecret[],
    {
      found,
      values,
    }: { found: "shell" | "env-file"; values: ReadonlyMap<string, string> },
  ): ResolvedSecret[] {
    return kept.map((secret) => {
      const value = values.get(secret.name) ?? null;
      return value === null ? secret : { name: secret.name, found, value };
    });
  }
}
