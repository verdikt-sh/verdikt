import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import type { SecretFilePort } from "@repo/core/modules/flow-secret/adapters/secret-file/secret-file.port";
import type { MaskedValue } from "@repo/core/modules/flow-secret/domain/services/secret-mask/secret-mask.domain-service";
import { FILE_OFFERED } from "@repo/core/modules/flow-secret/flow-secret.config";
import { SecretMaskService } from "@repo/core/modules/flow-secret/services/secret-mask/secret-mask.service";
import type { SecretName } from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import { SecretStoreService } from "@repo/core/modules/secret-store/secret-store.service";
import { z } from "zod";

export const FLOW_RUN_INPUTS: SecretName = "flow:run-inputs";

export const RUN_INPUTS_FILE_PORT = Symbol("RUN_INPUTS_FILE_PORT");

export type RunInputsPlace = "keychain" | "file" | "memory" | "unreadable";

export interface RunSecrets {
  secrets: MaskedValue[];
  originals: Record<string, string>;
}

const RUN_SECRETS_JSON = versionedJson<Record<string, RunSecrets>>(
  z.record(
    z.string(),
    z.object({
      secrets: z.array(
        z.object({ name: z.string().nullable(), value: z.string() }),
      ),
      originals: z.record(z.string(), z.string()),
    }),
  ),
);

interface Kept {
  place: RunInputsPlace;
  runs: Map<string, RunSecrets>;
}

@Injectable()
export class FlowRunInputsService implements OnApplicationBootstrap {
  private kept: Promise<Kept> | null = null;
  private readonly session = new Map<string, RunSecrets>();
  private writing: Promise<unknown> = Promise.resolve();
  private unwritten = false;

  public constructor(
    private readonly store: SecretStoreService,
    @Inject(RUN_INPUTS_FILE_PORT) private readonly file: SecretFilePort,
    private readonly config: CoreConfigService,
    private readonly masks: SecretMaskService,
  ) {}

  public onApplicationBootstrap(): void {
    void this.read();
  }

  public async place(): Promise<RunInputsPlace> {
    return (await this.read()).place;
  }

  public location(): string {
    return this.file.location();
  }

  public maskWith(values: readonly MaskedValue[]): (text: string) => string {
    return this.masks.maskWith(values).text;
  }

  public keep(runId: string, secrets: RunSecrets): Promise<boolean> {
    return this.change((runs) => {
      const known = runs.get(runId) ?? null;
      if (known !== null && JSON.stringify(known) === JSON.stringify(secrets)) {
        return false;
      }
      if (
        known === null &&
        secrets.secrets.length === 0 &&
        Object.keys(secrets.originals).length === 0
      ) {
        return false;
      }
      runs.set(runId, secrets);
      this.masks.keepRun(runId, secrets.secrets);
      return true;
    });
  }

  public async valuesOf(runId: string): Promise<RunSecrets | null> {
    return (await this.read()).runs.get(runId) ?? null;
  }

  public async forget(runId: string): Promise<void> {
    await this.change((runs) => {
      this.masks.forgetRun(runId);
      this.session.delete(runId);
      return runs.delete(runId);
    });
  }

  private change(
    decide: (runs: Map<string, RunSecrets>) => boolean,
  ): Promise<boolean> {
    const done = this.writing.then(() => this.apply(decide));
    this.writing = done.catch(() => null);
    return done;
  }

  private async apply(
    decide: (runs: Map<string, RunSecrets>) => boolean,
  ): Promise<boolean> {
    const kept = await this.read();
    const durable = this.writable(kept.place);
    if (!decide(kept.runs) && !this.unwritten) {
      return durable;
    }
    if (!durable) {
      for (const [runId, secrets] of kept.runs) {
        this.session.set(runId, secrets);
      }
      return false;
    }
    this.unwritten = true;
    this.unwritten = !(await this.write(kept));
    return !this.unwritten;
  }

  private async write(kept: Kept): Promise<boolean> {
    const text = RUN_SECRETS_JSON.stringify(Object.fromEntries(kept.runs));
    if (kept.place === "keychain") {
      return this.store.set(FLOW_RUN_INPUTS, text);
    }
    await this.file.write(text);
    return true;
  }

  private read(): Promise<Kept> {
    this.kept ??= this.load()
      .catch((): Kept => ({ place: "unreadable", runs: new Map() }))
      .then((kept) => {
        for (const [runId, secrets] of this.session) {
          if (!kept.runs.has(runId)) {
            kept.runs.set(runId, secrets);
          }
        }
        for (const [runId, secrets] of kept.runs) {
          this.masks.keepRun(runId, secrets.secrets);
        }
        if (!this.writable(kept.place)) {
          this.kept = null;
        }
        return kept;
      });
    return this.kept;
  }

  private async load(): Promise<Kept> {
    const text = await this.file.read();
    if (text !== null) {
      const runs = this.runsOf(text);
      return runs === null
        ? { place: "unreadable", runs: new Map() }
        : { place: "file", runs };
    }
    const read = await this.store.get(FLOW_RUN_INPUTS);
    if (read.state === "kept") {
      const runs = this.runsOf(read.value);
      return runs === null
        ? { place: "unreadable", runs: new Map() }
        : { place: "keychain", runs };
    }
    if (read.state === "unreadable") {
      return { place: "unreadable", runs: new Map() };
    }
    if (await this.store.canKeep()) {
      return { place: "keychain", runs: new Map() };
    }
    return FILE_OFFERED[this.config.getHostPlatform()]
      ? { place: "file", runs: new Map() }
      : { place: "memory", runs: new Map() };
  }

  private runsOf(text: string): Map<string, RunSecrets> | null {
    try {
      return new Map(Object.entries(RUN_SECRETS_JSON.parse(text)));
    } catch {
      return null;
    }
  }

  private writable(place: RunInputsPlace): boolean {
    return place === "keychain" || place === "file";
  }
}
