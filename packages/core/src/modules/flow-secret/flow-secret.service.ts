import { Injectable, type OnApplicationBootstrap } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import {
  EMPTY_SHELF,
  MIN_SECRET_LENGTH,
  type SecretPlace,
  type SecretShelf,
} from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
import { SecretKeptEvent } from "@repo/core/modules/flow-secret/domain/flow-secret/secret-kept.event";
import { MASK } from "@repo/core/modules/flow-secret/domain/services/secret-mask/secret-mask.domain-service";
import {
  type SecretRefusal,
  SecretShelfDomainService,
} from "@repo/core/modules/flow-secret/domain/services/secret-shelf/secret-shelf.domain-service";
import { FILE_OFFERED } from "@repo/core/modules/flow-secret/flow-secret.config";
import { FleetingSecretService } from "@repo/core/modules/flow-secret/services/fleeting-secret/fleeting-secret.service";
import {
  FlowRunInputsService,
  type RunSecrets,
} from "@repo/core/modules/flow-secret/services/flow-run-inputs/flow-run-inputs.service";
import {
  type KeptInputs,
  KeptInputsService,
} from "@repo/core/modules/flow-secret/services/kept-inputs/kept-inputs.service";
import {
  type FoundSecret,
  type ResolvedSecret,
  SecretLookupService,
  type SecretRequest,
  type ToolSecretRequest,
} from "@repo/core/modules/flow-secret/services/secret-lookup/secret-lookup.service";
import { SecretMaskService } from "@repo/core/modules/flow-secret/services/secret-mask/secret-mask.service";
import {
  SecretShelfKeepService,
  type Shelved,
} from "@repo/core/modules/flow-secret/services/secret-shelf-keep/secret-shelf-keep.service";

export { SECRET_NAME_PATTERN } from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
export { FLOW_SECRETS } from "@repo/core/modules/flow-secret/services/secret-shelf-keep/secret-shelf-keep.service";
export type { FoundSecret } from "@repo/core/modules/flow-secret/services/secret-lookup/secret-lookup.service";
export type { SecretPlace } from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
export type { RunSecrets } from "@repo/core/modules/flow-secret/services/flow-run-inputs/flow-run-inputs.service";
export type { KeptInputs } from "@repo/core/modules/flow-secret/services/kept-inputs/kept-inputs.service";

const SHOWN_START = 4;
const SHOWN_START_FROM = 16;

export interface ByteMask {
  reach: number;
  bytes: (bytes: Uint8Array) => Uint8Array;
  since: Date | null;
}

export interface SecretSummary {
  name: string;
  preview: string;
  flows: string[] | null;
  tools: string[];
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
  tools: string[];
}

export type SecretSetResult =
  | { state: "set" }
  | { state: "refused"; reason: SecretRefusal }
  | { state: "no-place" }
  | { state: "unreadable" }
  | { state: "unwritable" };

export interface SecretEnvironment {
  env: Record<string, string>;
  missing: string[];
  unreadable: boolean;
}

export interface ToolSecretLookup {
  secrets: FoundSecret[];
  envFileUnreadable: boolean;
}

export interface ToolSecretEnvironment extends SecretEnvironment {
  limited: string[];
  envFileUnreadable: boolean;
}

export type SecretAddResult = SecretSetResult | { state: "exists" };

interface Decided {
  result: SecretSetResult;
  next: SecretShelf | null;
}

type Decide = (shelved: Shelved) => Promise<Decided>;

interface Settable {
  shelved: Shelved;
  afresh: boolean;
}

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

@Injectable()
export class FlowSecretService implements OnApplicationBootstrap {
  private shelved: Promise<Shelved> | null = null;
  private loads = 0;
  private writing: Promise<unknown> = Promise.resolve();

  public constructor(
    private readonly keeper: SecretShelfKeepService,
    private readonly config: CoreConfigService,
    private readonly clock: ClockService,
    private readonly shelves: SecretShelfDomainService,
    private readonly masks: SecretMaskService,
    private readonly runInputs: FlowRunInputsService,
    private readonly lookups: SecretLookupService,
    private readonly kept: KeptInputsService,
    private readonly events: EventBus,
    public readonly fleeting: FleetingSecretService,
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

  public keepInputs(
    holderId: string,
    values: Readonly<Record<string, string>>,
  ): Promise<boolean> {
    return this.kept.keep(holderId, values);
  }

  public keptInputs(holderId: string): Promise<KeptInputs> {
    return this.kept.of(holderId);
  }

  public forgetKeptInputs(holderId: string): Promise<void> {
    return this.kept.forget(holderId);
  }

  public maskText(text: string): string {
    return this.masks.text(text);
  }

  public async textMask(): Promise<((text: string) => string) | null> {
    const shelved = await this.read();
    return shelved.state === "unreadable"
      ? null
      : (text) => this.masks.text(text);
  }

  public logCutAt(text: string): number {
    return this.masks.cutAt(text);
  }

  public async byteMask(): Promise<ByteMask | null> {
    const shelved = await this.read();
    if (shelved.state === "unreadable") {
      return null;
    }
    await this.fleeting.load();
    const { longestForm: reach, bytes } = this.masks.current();
    return {
      reach,
      bytes,
      since: this.keeper.shelfOf(shelved).startedAgainAt,
    };
  }

  public async overview(): Promise<SecretOverview> {
    const shelved = await this.read();
    const kept = this.keeper.shelfOf(shelved).secrets;
    const place = await this.keeper.placeFor(shelved);
    return {
      place,
      fileOffered: place === null && this.mayKeepInFile(),
      file: this.keeper.fileLocation(),
      unreadable: shelved.state === "unreadable",
      shortest: MIN_SECRET_LENGTH,
      secrets: kept.map(
        ({ name, value, flows, tools, setAt, replacedAt, usedAt }) => ({
          name,
          preview: previewOf(value),
          flows,
          tools,
          setAt,
          replacedAt,
          usedAt,
        }),
      ),
    };
  }

  public async set(input: SecretInput): Promise<SecretSetResult> {
    const result = await this.changeFrom(
      () => this.settable(),
      async (shelved) => this.withSecret(shelved, input),
    );
    this.toldOf(input.name, result);
    return result;
  }

  public async add(input: SecretInput): Promise<SecretAddResult> {
    const seen = { exists: false };
    const result = await this.change(async (shelved) => {
      const shelf = this.keeper.shelfOf(shelved);
      seen.exists = this.shelves.find(shelf, input.name) !== null;
      return seen.exists
        ? { result: { state: "set" }, next: null }
        : this.withSecret(shelved, input);
    });
    if (seen.exists) {
      return { state: "exists" };
    }
    this.toldOf(input.name, result);
    return result;
  }

  private withSecret(shelved: Shelved, input: SecretInput): Decided {
    if (shelved.state !== "kept") {
      return { result: notKept(shelved), next: null };
    }
    const changed = this.shelves.set(shelved.shelf, {
      ...input,
      at: this.clock.now(),
    });
    return changed.refused === null
      ? { result: { state: "set" }, next: changed.shelf }
      : { result: { state: "refused", reason: changed.refused }, next: null };
  }

  private toldOf(name: string, { state }: SecretSetResult): void {
    if (state === "set") {
      this.events.publish(new SecretKeptEvent(name));
    }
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

  public keepInFile(): Promise<boolean> {
    return this.queued(() => this.keepInFileNow());
  }

  private async keepInFileNow(): Promise<boolean> {
    const shelved = await this.read();
    if (shelved.state === "kept") {
      return shelved.place === "file";
    }
    if (
      !this.mayKeepInFile() ||
      (await this.keeper.placeFor(shelved)) !== null
    ) {
      return false;
    }
    const shelf: SecretShelf =
      shelved.state === "unreadable" ? this.startedAgain() : EMPTY_SHELF;
    if (!(await this.keeper.write("file", shelf))) {
      return false;
    }
    this.keepNow({ state: "kept", place: "file", shelf });
    return true;
  }

  private mayKeepInFile(): boolean {
    return FILE_OFFERED[this.config.getHostPlatform()];
  }

  private startedAgain(): SecretShelf {
    return { ...EMPTY_SHELF, startedAgainAt: this.clock.now() };
  }

  private keepNow(shelved: Extract<Shelved, { state: "kept" }>): void {
    this.loads += 1;
    this.shelved = Promise.resolve(shelved);
    this.masks.keep(shelved.shelf);
  }

  public async lookup(request: SecretRequest): Promise<FoundSecret[]> {
    return this.lookups.foundIn(
      this.lookups.forFlow(await this.read(), request),
    );
  }

  public async fromShell(names: readonly string[]): Promise<string[]> {
    const shelf = this.keeper.shelfOf(await this.read());
    return [
      ...this.lookups
        .fromShell(
          names.filter((name) => this.shelves.find(shelf, name) === null),
        )
        .keys(),
    ];
  }

  public async environmentFor(
    request: SecretRequest,
  ): Promise<SecretEnvironment> {
    if (request.names.length === 0) {
      return { env: {}, missing: [], unreadable: false };
    }
    const shelved = await this.read();
    return this.handedOver(shelved, this.lookups.forFlow(shelved, request));
  }

  public async lookupForTool(
    request: ToolSecretRequest,
  ): Promise<ToolSecretLookup> {
    const { resolved, envFileUnreadable } = await this.lookups.forTool(
      await this.read(),
      request,
    );
    return { secrets: this.lookups.foundIn(resolved), envFileUnreadable };
  }

  public async environmentForTool(
    request: ToolSecretRequest,
  ): Promise<ToolSecretEnvironment> {
    const shelved = await this.read();
    const { resolved, envFileUnreadable } = await this.lookups.forTool(
      shelved,
      request,
    );
    return {
      ...this.handedOver(shelved, resolved),
      limited: resolved
        .filter(({ found }) => found === "limited")
        .map(({ name }) => name),
      envFileUnreadable,
    };
  }

  private handedOver(
    shelved: Shelved,
    resolved: readonly ResolvedSecret[],
  ): SecretEnvironment {
    const env: Record<string, string> = {};
    const missing: string[] = [];
    const fromDevice: string[] = [];
    for (const { name, found, value } of resolved) {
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
      this.markUsed(fromDevice);
    }
    return { env, missing, unreadable: shelved.state === "unreadable" };
  }

  private markUsed(names: readonly string[]): void {
    void this.change(async (now) =>
      Promise.resolve({
        result: { state: "set" },
        next:
          now.state === "kept"
            ? this.shelves.used(now.shelf, { names, at: this.clock.now() })
            : null,
      }),
    );
  }

  private async settable(): Promise<Settable> {
    const shelved = await this.read();
    if (shelved.state !== "unreadable") {
      return { shelved, afresh: false };
    }
    const place = await this.keeper.placeFor(shelved);
    return place === null
      ? { shelved, afresh: false }
      : {
          shelved: { state: "kept", place, shelf: this.startedAgain() },
          afresh: true,
        };
  }

  private change(decide: Decide): Promise<SecretSetResult> {
    return this.changeFrom(
      async () => ({ shelved: await this.read(), afresh: false }),
      decide,
    );
  }

  private changeFrom(
    from: () => Promise<Settable>,
    decide: Decide,
  ): Promise<SecretSetResult> {
    return this.queued(async () => this.changeNow(await from(), decide));
  }

  private queued<T>(change: () => Promise<T>): Promise<T> {
    const done = this.writing.then(change);
    this.writing = done.catch(() => null);
    return done;
  }

  private async changeNow(
    { shelved, afresh }: Settable,
    decide: Decide,
  ): Promise<SecretSetResult> {
    const { result, next } = await decide(shelved);
    if (next === null || shelved.state !== "kept") {
      return result;
    }
    const written = await (afresh
      ? this.keeper.replace(shelved.place, next)
      : this.keeper.write(shelved.place, next));
    if (!written) {
      return { state: "unwritable" };
    }
    this.keepNow({ ...shelved, shelf: next });
    return result;
  }

  private read(): Promise<Shelved> {
    this.shelved ??= this.loaded();
    return this.shelved;
  }

  private async loaded(): Promise<Shelved> {
    this.loads += 1;
    const load = this.loads;
    const shelved = await this.keeper
      .load()
      .catch((): Shelved => ({ state: "unreadable", from: "keychain" }));
    if (load !== this.loads) {
      return this.read();
    }
    if (shelved.state !== "unreadable") {
      this.masks.keep(this.keeper.shelfOf(shelved));
    }
    if (shelved.state !== "kept") {
      this.shelved = null;
    }
    return shelved;
  }
}
