import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import {
  SECRET_FILE_PORT,
  type SecretFilePort,
} from "@repo/core/modules/flow-secret/adapters/secret-file/secret-file.port";
import {
  EMPTY_SHELF,
  MIN_SECRET_LENGTH,
  type SecretPlace,
  type SecretShelf,
} from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
import { MASK } from "@repo/core/modules/flow-secret/domain/services/secret-mask/secret-mask.domain-service";
import {
  type SecretRefusal,
  SecretShelfDomainService,
} from "@repo/core/modules/flow-secret/domain/services/secret-shelf/secret-shelf.domain-service";
import { FILE_OFFERED } from "@repo/core/modules/flow-secret/flow-secret.config";
import {
  FlowRunInputsService,
  type RunSecrets,
} from "@repo/core/modules/flow-secret/services/flow-run-inputs/flow-run-inputs.service";
import { SecretMaskService } from "@repo/core/modules/flow-secret/services/secret-mask/secret-mask.service";
import { SecretShelfTextService } from "@repo/core/modules/flow-secret/services/secret-shelf-text/secret-shelf-text.service";
import type { SecretName } from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import { SecretStoreService } from "@repo/core/modules/secret-store/secret-store.service";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";

export { SECRET_NAME_PATTERN } from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
export type { SecretPlace } from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
export type { RunSecrets } from "@repo/core/modules/flow-secret/services/flow-run-inputs/flow-run-inputs.service";

export const FLOW_SECRETS: SecretName = "flow:secrets";

const SHOWN_START = 4;
const SHOWN_START_FROM = 16;
export type SecretLookup =
  | "device"
  | "shell"
  | "limited"
  | "missing"
  | "unreadable";

const FOUND_FOR_A_RUN: Record<SecretLookup, boolean> = {
  device: true,
  shell: true,
  limited: false,
  missing: false,
  unreadable: false,
};

export interface ByteMask {
  reach: number;
  bytes: (bytes: Uint8Array) => Uint8Array;
}

export interface SecretSummary {
  name: string;
  preview: string;
  flows: string[] | null;
  setAt: Date;
  replacedAt: Date | null;
  usedAt: Date | null;
}

export interface SecretOverview {
  place: SecretPlace | null;
  fileOffered: boolean;
  file: string;
  unreadable: boolean;
  secrets: SecretSummary[];
  shortest: number;
}

export interface SecretInput {
  name: string;
  value: string;
  flows: string[] | null;
}

export type SecretSetResult =
  | { state: "set" }
  | { state: "refused"; reason: SecretRefusal }
  | { state: "no-place" }
  | { state: "unreadable" }
  | { state: "unwritable" };

export interface SecretRequest {
  flow: string;
  names: readonly string[];
}

export interface FoundSecret {
  name: string;
  found: SecretLookup;
  ready: boolean;
}

export interface SecretEnvironment {
  env: Record<string, string>;
  missing: string[];
  unreadable: boolean;
}

interface Resolved {
  found: SecretLookup;
  value: string | null;
}

type Shelved =
  | { state: "kept"; place: SecretPlace; shelf: SecretShelf }
  | { state: "none" }
  | { state: "unreadable" };

function previewOf(value: string): string {
  return value.length >= SHOWN_START_FROM
    ? `${value.slice(0, SHOWN_START)}${MASK}`
    : MASK;
}

function notKept(
  shelved: Exclude<Shelved, { state: "kept" }>,
): SecretSetResult {
  return shelved.state === "none"
    ? { state: "no-place" }
    : { state: "unreadable" };
}

function shelfOf(shelved: Shelved): SecretShelf {
  return shelved.state === "kept" ? shelved.shelf : EMPTY_SHELF;
}

@Injectable()
export class FlowSecretService implements OnApplicationBootstrap {
  private shelved: Promise<Shelved> | null = null;
  private keychain: Promise<boolean> | null = null;
  private writing: Promise<unknown> = Promise.resolve();

  public constructor(
    private readonly store: SecretStoreService,
    @Inject(SECRET_FILE_PORT) private readonly file: SecretFilePort,
    private readonly shell: ShellEnvironmentService,
    private readonly config: CoreConfigService,
    private readonly clock: ClockService,
    private readonly shelves: SecretShelfDomainService,
    private readonly texts: SecretShelfTextService,
    private readonly masks: SecretMaskService,
    private readonly runInputs: FlowRunInputsService,
  ) {}

  public onApplicationBootstrap(): void {
    void this.read();
  }

  public runInputsMaskWith(
    values: readonly RunSecrets["secrets"][number][],
  ): (text: string) => string {
    return this.runInputs.maskWith(values);
  }

  public keepRunInputs(runId: string, secrets: RunSecrets): Promise<boolean> {
    return this.runInputs.keep(runId, secrets);
  }

  public runInputsOf(runId: string): Promise<RunSecrets | null> {
    return this.runInputs.valuesOf(runId);
  }

  public forgetRunInputs(runId: string): Promise<void> {
    return this.runInputs.forget(runId);
  }

  public maskText(text: string): string {
    return this.masks.text(text);
  }

  public logCutAt(text: string): number {
    return this.masks.cutAt(text);
  }

  public async byteMask(): Promise<ByteMask | null> {
    const shelved = await this.read();
    if (shelved.state === "unreadable") {
      return null;
    }
    const mask = this.masks.current();
    return { reach: mask.longestForm, bytes: mask.bytes };
  }

  public async overview(): Promise<SecretOverview> {
    const shelved = await this.read();
    const kept = shelfOf(shelved).secrets;
    return {
      place: shelved.state === "kept" ? shelved.place : null,
      fileOffered:
        shelved.state === "none" && FILE_OFFERED[this.config.getHostPlatform()],
      file: this.file.location(),
      unreadable: shelved.state === "unreadable",
      shortest: MIN_SECRET_LENGTH,
      secrets: kept.map(
        ({ name, value, flows, setAt, replacedAt, usedAt }) => ({
          name,
          preview: previewOf(value),
          flows,
          setAt,
          replacedAt,
          usedAt,
        }),
      ),
    };
  }

  public set(input: SecretInput): Promise<SecretSetResult> {
    return this.change(async (shelved) => {
      if (shelved.state !== "kept") {
        return { result: notKept(shelved), next: null };
      }
      const changed = this.shelves.set(shelved.shelf, {
        ...input,
        at: this.clock.now(),
      });
      if (changed.refused !== null) {
        return {
          result: { state: "refused", reason: changed.refused },
          next: null,
        };
      }
      return { result: { state: "set" }, next: changed.shelf };
    });
  }

  public async forget(name: string): Promise<boolean> {
    const result = await this.change(async (shelved) => {
      if (shelved.state !== "kept") {
        return { result: notKept(shelved), next: null };
      }
      return {
        result: { state: "set" },
        next: this.shelves.forget(shelved.shelf, name),
      };
    });
    return result.state === "set";
  }

  public async keepInFile(): Promise<boolean> {
    const shelved = await this.read();
    if (
      shelved.state !== "none" ||
      !FILE_OFFERED[this.config.getHostPlatform()]
    ) {
      return shelved.state === "kept" && shelved.place === "file";
    }
    try {
      await this.file.write(this.texts.toFile(EMPTY_SHELF));
    } catch {
      return false;
    }
    this.shelved = Promise.resolve({
      state: "kept",
      place: "file",
      shelf: EMPTY_SHELF,
    });
    return true;
  }

  public async lookup({ flow, names }: SecretRequest): Promise<FoundSecret[]> {
    const shelved = await this.read();
    const shell = this.shell.agentEnvironment({});
    return names.map((name) => {
      const { found } = this.resolve(shelved, { shell, name, flow });
      return { name, found, ready: FOUND_FOR_A_RUN[found] };
    });
  }

  public async fromShell(names: readonly string[]): Promise<string[]> {
    const shelf = shelfOf(await this.read());
    const shell = this.shell.agentEnvironment({});
    return names.filter(
      (name) =>
        this.shelves.find(shelf, name) === null &&
        this.maskedShellValue(shell, name) !== null,
    );
  }

  public async environmentFor(
    request: SecretRequest,
  ): Promise<SecretEnvironment> {
    if (request.names.length === 0) {
      return { env: {}, missing: [], unreadable: false };
    }
    const shelved = await this.read();
    const shell = this.shell.agentEnvironment({});
    const env: Record<string, string> = {};
    const missing: string[] = [];
    const fromDevice: string[] = [];
    for (const name of request.names) {
      const { found, value } = this.resolve(shelved, {
        shell,
        name,
        flow: request.flow,
      });
      if (value === null) {
        missing.push(name);
        continue;
      }
      env[name] = value;
      if (found === "device") {
        fromDevice.push(name);
      }
    }
    if (fromDevice.length > 0) {
      void this.change(async (now) =>
        Promise.resolve({
          result: { state: "set" },
          next:
            now.state === "kept"
              ? this.shelves.used(now.shelf, {
                  names: fromDevice,
                  at: this.clock.now(),
                })
              : null,
        }),
      );
    }
    return { env, missing, unreadable: shelved.state === "unreadable" };
  }

  private resolve(
    shelved: Shelved,
    {
      shell,
      name,
      flow,
    }: {
      shell: Record<string, string | undefined>;
      name: string;
      flow: string;
    },
  ): Resolved {
    const shelf = shelfOf(shelved);
    if (this.shelves.accessOf(shelf, { name, flow }) === "kept") {
      return {
        found: "device",
        value: this.shelves.find(shelf, name)?.value ?? null,
      };
    }
    if (shelved.state === "unreadable") {
      return { found: "unreadable", value: null };
    }
    const fromShell = this.maskedShellValue(shell, name);
    if (fromShell !== null) {
      return { found: "shell", value: fromShell };
    }
    return {
      found:
        this.shelves.accessOf(shelf, { name, flow }) === "limited"
          ? "limited"
          : "missing",
      value: null,
    };
  }

  private maskedShellValue(
    shell: Record<string, string | undefined>,
    name: string,
  ): string | null {
    const value = shell[name];
    if (value === undefined || value === "") {
      return null;
    }
    this.masks.keepShell(name, value);
    return value;
  }

  private change(
    decide: (
      shelved: Shelved,
    ) => Promise<{ result: SecretSetResult; next: SecretShelf | null }>,
  ): Promise<SecretSetResult> {
    const done = this.writing.then(() => this.changeNow(decide));
    this.writing = done.catch(() => null);
    return done;
  }

  private async changeNow(
    decide: (
      shelved: Shelved,
    ) => Promise<{ result: SecretSetResult; next: SecretShelf | null }>,
  ): Promise<SecretSetResult> {
    const shelved = await this.read();
    const { result, next } = await decide(shelved);
    if (next === null || shelved.state !== "kept") {
      return result;
    }
    const written = await this.write(shelved.place, next);
    if (!written) {
      return { state: "unwritable" };
    }
    this.shelved = Promise.resolve({ ...shelved, shelf: next });
    this.masks.keep(next);
    return result;
  }

  private async write(
    place: SecretPlace,
    shelf: SecretShelf,
  ): Promise<boolean> {
    if (place === "keychain") {
      return this.store.set(FLOW_SECRETS, this.texts.toKeychain(shelf));
    }
    try {
      await this.file.write(this.texts.toFile(shelf));
      return true;
    } catch {
      return false;
    }
  }

  private read(): Promise<Shelved> {
    this.shelved ??= this.load()
      .catch((): Shelved => ({ state: "unreadable" }))
      .then((shelved) => {
        if (shelved.state !== "unreadable") {
          this.masks.keep(shelfOf(shelved));
        }
        if (shelved.state !== "kept") {
          this.shelved = null;
        }
        return shelved;
      });
    return this.shelved;
  }

  private async load(): Promise<Shelved> {
    let text: string | null;
    try {
      text = await this.file.read();
    } catch {
      return { state: "unreadable" };
    }
    if (text !== null) {
      const shelf = this.texts.fromFile(text, this.clock.now());
      return shelf === null
        ? { state: "unreadable" }
        : { state: "kept", place: "file", shelf };
    }
    const read = await this.store.get(FLOW_SECRETS);
    if (read.state === "kept") {
      const shelf = this.texts.fromKeychain(read.value);
      return shelf === null
        ? { state: "unreadable" }
        : { state: "kept", place: "keychain", shelf };
    }
    if (read.state === "unreadable") {
      return { state: "unreadable" };
    }
    return (await this.canKeep())
      ? { state: "kept", place: "keychain", shelf: EMPTY_SHELF }
      : { state: "none" };
  }

  private canKeep(): Promise<boolean> {
    this.keychain ??= this.store.canKeep().then((answer) => {
      if (!answer) {
        this.keychain = null;
      }
      return answer;
    });
    return this.keychain;
  }
}
