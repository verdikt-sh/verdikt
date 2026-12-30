import { Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  EMPTY_SHELF,
  type SecretShelf,
} from "@repo/core/modules/flow-secret/domain/flow-secret/flow-secret.types";
import { SecretShelfDomainService } from "@repo/core/modules/flow-secret/domain/services/secret-shelf/secret-shelf.domain-service";
import { SecretMaskService } from "@repo/core/modules/flow-secret/services/secret-mask/secret-mask.service";
import {
  SecretShelfKeepService,
  type Shelved,
} from "@repo/core/modules/flow-secret/services/secret-shelf-keep/secret-shelf-keep.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";

export type KeptShelf = Extract<Shelved, { state: "kept" }>;

export interface Decided<Result> {
  result: Result;
  next: SecretShelf | null;
}

export type Decide<Result> = (shelved: Shelved) => Promise<Decided<Result>>;

export interface Settable {
  shelved: Shelved;
  afresh: boolean;
}

export interface Unwritable {
  state: "unwritable";
}

@Injectable()
export class SecretShelfHoldService {
  private shelved: Promise<Shelved> | null = null;
  private loads = 0;
  private writing: Promise<unknown> = Promise.resolve();

  public constructor(
    private readonly keeper: SecretShelfKeepService,
    private readonly clock: ClockService,
    private readonly shelves: SecretShelfDomainService,
    private readonly masks: SecretMaskService,
    private readonly preferences: PreferenceService,
  ) {}

  public read(): Promise<Shelved> {
    this.shelved ??= this.loaded();
    return this.shelved;
  }

  public startedAgain(): SecretShelf {
    return { ...EMPTY_SHELF, startedAgainAt: this.clock.now() };
  }

  public keepNow(shelved: KeptShelf): void {
    this.loads += 1;
    this.shelved = Promise.resolve(shelved);
    this.masks.keep(shelved.shelf);
  }

  public async settable(): Promise<Settable> {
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

  public change<Result>(decide: Decide<Result>): Promise<Result | Unwritable> {
    return this.changeFrom(
      async () => ({ shelved: await this.read(), afresh: false }),
      decide,
    );
  }

  public changeFrom<Result>(
    from: () => Promise<Settable>,
    decide: Decide<Result>,
  ): Promise<Result | Unwritable> {
    return this.queued(async () => this.changeNow(await from(), decide));
  }

  public queued<T>(change: () => Promise<T>): Promise<T> {
    const done = this.writing.then(change);
    this.writing = done.catch(() => null);
    return done;
  }

  private async changeNow<Result>(
    { shelved, afresh }: Settable,
    decide: Decide<Result>,
  ): Promise<Result | Unwritable> {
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

  private async loaded(): Promise<Shelved> {
    this.loads += 1;
    const load = this.loads;
    const shelved = await this.keeper
      .load()
      .catch((): Shelved => ({ state: "unreadable", from: "keychain" }));
    if (load !== this.loads) {
      return this.read();
    }
    if (shelved.state === "kept" && !shelved.shelf.bySpace) {
      return this.spreadOverSpaces(shelved, load);
    }
    if (shelved.state !== "unreadable") {
      this.masks.keep(this.keeper.shelfOf(shelved));
    }
    if (shelved.state !== "kept") {
      this.shelved = null;
    }
    return shelved;
  }

  private async spreadOverSpaces(
    shelved: KeptShelf,
    load: number,
  ): Promise<Shelved> {
    const attached = await this.preferences.attachedOrganisations();
    if (load !== this.loads) {
      return this.read();
    }
    const spread: Shelved = {
      ...shelved,
      shelf: this.shelves.spread(shelved.shelf, [null, ...attached]),
    };
    this.masks.keep(spread.shelf);
    void this.change(async (now) =>
      Promise.resolve({
        result: null,
        next: now.state === "kept" ? now.shelf : null,
      }),
    );
    return spread;
  }
}
