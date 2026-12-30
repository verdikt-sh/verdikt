import { Injectable, type OnApplicationBootstrap } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { isRead, type SpaceRead } from "@repo/core/libs/space/space-read";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import {
  EMPTY_SHELF,
  FOR_EVERY_SPACE,
  type FlowSecret,
  MIN_SECRET_LENGTH,
  type SecretKey,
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
  type SecretSpace,
  type ToolSecretRequest,
} from "@repo/core/modules/flow-secret/services/secret-lookup/secret-lookup.service";
import { SecretMaskService } from "@repo/core/modules/flow-secret/services/secret-mask/secret-mask.service";
import {
  type Decided,
  SecretShelfHoldService,
} from "@repo/core/modules/flow-secret/services/secret-shelf-hold/secret-shelf-hold.service";
import {
  SecretShelfKeepService,
  type Shelved,
} from "@repo/core/modules/flow-secret/services/secret-shelf-keep/secret-shelf-keep.service";

export {
  FOR_EVERY_SPACE,
  SECRET_NAME_PATTERN,
} from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
export { FLOW_SECRETS } from "@repo/core/modules/flow-secret/services/secret-shelf-keep/secret-shelf-keep.service";
export type {
  FoundSecret,
  SecretSpace,
} from "@repo/core/modules/flow-secret/services/secret-lookup/secret-lookup.service";
export type { SecretPlace } from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
export type { RunSecrets } from "@repo/core/modules/flow-secret/services/flow-run-inputs/flow-run-inputs.service";
export type { KeptInputs } from "@repo/core/modules/flow-secret/services/kept-inputs/kept-inputs.service";

export interface TaskSpaces {
  shown(): Promise<string | null>;
  spacesOf(taskIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
}

const NO_TASK_KNOWN: TaskSpaces = {
  shown: () =>
    Promise.reject(new Error("nothing says which space the screen shows")),
  spacesOf: () =>
    Promise.reject(new Error("nothing says which space a task is in")),
};

const SHOWN_START = 4;
const SHOWN_START_FROM = 16;

export interface ByteMask {
  reach: number;
  bytes: (bytes: Uint8Array) => Uint8Array;
  since: Date | null;
}

export interface SecretSummary {
  space: string | null;
  common: boolean;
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
  space: string | null;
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
  private tasks: TaskSpaces = NO_TASK_KNOWN;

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
    private readonly hold: SecretShelfHoldService,
  ) {}

  public onApplicationBootstrap(): void {
    void this.hold.read();
  }

  public spacesWith(tasks: TaskSpaces): void {
    this.tasks = tasks;
  }

  public async spaceOf(from: SecretSpace): Promise<string | null> {
    if ("common" in from) {
      return FOR_EVERY_SPACE;
    }
    if ("space" in from) {
      return from.space;
    }
    const { taskId } = from;
    return taskId === null
      ? this.tasks.shown()
      : ((await this.tasks.spacesOf([taskId])).get(taskId) ?? null);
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

  public logCutAt(text: string): number {
    return this.masks.cutAt(text);
  }

  public async byteMask(): Promise<ByteMask | null> {
    const shelved = await this.hold.read();
    if (shelved.state === "unreadable") {
      return null;
    }
    const mask = this.masks.current();
    return {
      reach: mask.longestForm,
      bytes: mask.bytes,
      since: this.keeper.shelfOf(shelved).startedAgainAt,
    };
  }

  public overview(read: SpaceRead): Promise<SecretOverview> {
    return this.overviewOf(
      (shelf) => shelf.secrets.filter((secret) => isRead(read, secret.space)),
      (space) => (space === FOR_EVERY_SPACE ? null : space),
    );
  }

  public overviewReadBy(reader: string | null): Promise<SecretOverview> {
    return this.overviewOf(
      (shelf) => this.shelves.readableIn(shelf, reader),
      () => reader,
    );
  }

  private async overviewOf(
    kept: (shelf: SecretShelf) => FlowSecret[],
    listedIn: (space: string | null) => string | null,
  ): Promise<SecretOverview> {
    const shelved = await this.hold.read();
    const place = await this.keeper.placeFor(shelved);
    return {
      place,
      fileOffered: place === null && this.mayKeepInFile(),
      file: this.keeper.fileLocation(),
      unreadable: shelved.state === "unreadable",
      shortest: MIN_SECRET_LENGTH,
      secrets: kept(this.keeper.shelfOf(shelved)).map(
        ({ space, name, value, flows, tools, setAt, replacedAt, usedAt }) => ({
          space: listedIn(space),
          common: space === FOR_EVERY_SPACE,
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
    const result = await this.hold.changeFrom(
      () => this.hold.settable(),
      async (shelved) => this.withSecret(shelved, input),
    );
    this.toldOf(input.name, result);
    return result;
  }

  public async add(input: SecretInput): Promise<SecretAddResult> {
    const seen = { exists: false };
    const result = await this.hold.change<SecretSetResult>(async (shelved) => {
      const shelf = this.keeper.shelfOf(shelved);
      seen.exists = this.shelves.find(shelf, input) !== null;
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

  private withSecret(
    shelved: Shelved,
    input: SecretInput,
  ): Decided<SecretSetResult> {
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

  public async forget(key: SecretKey): Promise<boolean> {
    const result = await this.hold.change<SecretSetResult>(async (shelved) => {
      if (shelved.state !== "kept") {
        return { result: notKept(shelved), next: null };
      }
      return {
        result: { state: "set" },
        next: this.shelves.forget(shelved.shelf, key),
      };
    });
    return result.state === "set";
  }

  public keepInFile(): Promise<boolean> {
    return this.hold.queued(() => this.keepInFileNow());
  }

  private async keepInFileNow(): Promise<boolean> {
    const shelved = await this.hold.read();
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
      shelved.state === "unreadable" ? this.hold.startedAgain() : EMPTY_SHELF;
    if (!(await this.keeper.write("file", shelf))) {
      return false;
    }
    this.hold.keepNow({ state: "kept", place: "file", shelf });
    return true;
  }

  private mayKeepInFile(): boolean {
    return FILE_OFFERED[this.config.getHostPlatform()];
  }

  public async lookup({
    from,
    ...request
  }: SecretRequest): Promise<FoundSecret[]> {
    const [space, shelved] = await Promise.all([
      this.spaceOf(from),
      this.hold.read(),
    ]);
    return this.lookups.foundIn(
      this.lookups.forFlow(shelved, { ...request, space }),
    );
  }

  public async fromShell({
    read,
    names,
  }: {
    read: SpaceRead;
    names: readonly string[];
  }): Promise<string[]> {
    const kept = new Set(
      this.keeper
        .shelfOf(await this.hold.read())
        .secrets.filter(
          ({ space }) => space === FOR_EVERY_SPACE || isRead(read, space),
        )
        .map(({ name }) => name),
    );
    return [
      ...this.lookups.fromShell(names.filter((name) => !kept.has(name))).keys(),
    ];
  }

  public async environmentFor({
    from,
    ...request
  }: SecretRequest): Promise<SecretEnvironment> {
    if (request.names.length === 0) {
      return { env: {}, missing: [], unreadable: false };
    }
    const [space, shelved] = await Promise.all([
      this.spaceOf(from),
      this.hold.read(),
    ]);
    return this.handedOver(shelved, {
      space,
      resolved: this.lookups.forFlow(shelved, { ...request, space }),
    });
  }

  public async lookupForTool({
    from,
    ...request
  }: ToolSecretRequest): Promise<ToolSecretLookup> {
    const [space, shelved] = await Promise.all([
      this.spaceOf(from),
      this.hold.read(),
    ]);
    const { resolved, envFileUnreadable } = await this.lookups.forTool(
      shelved,
      { ...request, space },
    );
    return { secrets: this.lookups.foundIn(resolved), envFileUnreadable };
  }

  public async environmentForTool({
    from,
    ...request
  }: ToolSecretRequest): Promise<ToolSecretEnvironment> {
    const [space, shelved] = await Promise.all([
      this.spaceOf(from),
      this.hold.read(),
    ]);
    const { resolved, envFileUnreadable } = await this.lookups.forTool(
      shelved,
      { ...request, space },
    );
    return {
      ...this.handedOver(shelved, { space, resolved }),
      limited: resolved
        .filter(({ found }) => found === "limited")
        .map(({ name }) => name),
      envFileUnreadable,
    };
  }

  private handedOver(
    shelved: Shelved,
    {
      space,
      resolved,
    }: { space: string | null; resolved: readonly ResolvedSecret[] },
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
      this.markUsed({ space, names: fromDevice });
    }
    return { env, missing, unreadable: shelved.state === "unreadable" };
  }

  private markUsed(use: {
    space: string | null;
    names: readonly string[];
  }): void {
    void this.hold.change(async (now) =>
      Promise.resolve({
        result: { state: "set" },
        next:
          now.state === "kept"
            ? this.shelves.used(now.shelf, { ...use, at: this.clock.now() })
            : null,
      }),
    );
  }
}
