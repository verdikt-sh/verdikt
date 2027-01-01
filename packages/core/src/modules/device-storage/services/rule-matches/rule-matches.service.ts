import { Injectable } from "@nestjs/common";
import type {
  ListedItem,
  MatchedPaths,
  PathSearch,
  TaskStorageSource,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import { RemovalGuardDomainService } from "@repo/core/modules/device-storage/domain/services/removal-guard/removal-guard.domain-service";
import { RulePatternDomainService } from "@repo/core/modules/device-storage/domain/services/rule-pattern/rule-pattern.domain-service";
import type { DeviceStorageChoices } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import { ListedKindsService } from "@repo/core/modules/device-storage/services/listed-kinds/listed-kinds.service";
import { StorageOverviewService } from "@repo/core/modules/device-storage/services/storage-overview/storage-overview.service";

const KIND = "ignored-files";

const PATTERNS_HELD = 8;

type Found = Map<string, Promise<MatchedPaths | null>>;

interface Listing {
  items: readonly ListedItem[];
  sizes: ReadonlyMap<string, ReadonlyMap<string, number>>;
  held: Map<string, HeldMatches>;
}

interface HeldMatches {
  pins: string;
  found: Found;
}

interface Looking {
  listing: Listing;
  found: Found;
  isHeldInside: boolean;
}

export interface MatchesAsked {
  source: TaskStorageSource;
  taskId: string;
  patterns: readonly string[];
  choices: DeviceStorageChoices | null;
}

function listingOf(items: readonly ListedItem[]): Listing {
  const byTask = Map.groupBy(items, ({ taskId }) => taskId ?? "");
  return {
    items,
    sizes: new Map(
      [...byTask].map(([taskId, held]) => [
        taskId,
        new Map(held.map(({ name, bytes }) => [name, bytes])),
      ]),
    ),
    held: new Map(),
  };
}

function together(matched: readonly MatchedPaths[]): MatchedPaths {
  const files = new Map(
    matched.flatMap((one) => one.files.map((file) => [file.path, file])),
  );
  const isInside = (path: string): boolean => {
    const names = path.split("/");
    return names
      .slice(0, -1)
      .some((_, index) => files.has(names.slice(0, index + 1).join("/")));
  };
  return {
    files: [...files.values()].filter(({ path }) => !isInside(path)),
    notIgnored: matched.reduce((sum, { notIgnored }) => sum + notIgnored, 0),
  };
}

@Injectable()
export class RuleMatchesService {
  private listing: Listing | null = null;

  public constructor(
    private readonly listed: ListedKindsService,
    private readonly sizes: StorageOverviewService,
    private readonly patterns: RulePatternDomainService,
    private readonly guard: RemovalGuardDomainService,
  ) {}

  public async in(asked: MatchesAsked): Promise<MatchedPaths> {
    return together([...(await this.each(asked)).values()]);
  }

  public async each(
    asked: MatchesAsked,
  ): Promise<ReadonlyMap<string, MatchedPaths>> {
    const { taskId, choices, patterns } = asked;
    const listing = await this.current();
    const pins = choices === null ? [] : this.guard.pathPinsOf(choices, taskId);
    const found = this.heldFor(listing, { taskId, pins: JSON.stringify(pins) });
    if (patterns.some((pattern) => !found.has(pattern))) {
      this.look(asked, { found, listing, isHeldInside: pins.length > 0 });
    }
    const matched = await Promise.all(
      patterns.map(async (pattern) => {
        const own = await found.get(pattern);
        return own ? [[pattern, together([own])] as const] : [];
      }),
    );
    return new Map(matched.flat());
  }

  public removedIn(taskId: string): void {
    this.listed.removedApart(KIND);
    this.listing?.held.delete(taskId);
  }

  private heldFor(
    listing: Listing,
    { taskId, pins }: { taskId: string; pins: string },
  ): Found {
    const last = listing.held.get(taskId) ?? null;
    if (last?.pins === pins) {
      return last.found;
    }
    const found: Found = new Map();
    listing.held.set(taskId, { pins, found });
    return found;
  }

  private look(
    { source, taskId, patterns, choices }: MatchesAsked,
    { found, listing, isHeldInside }: Looking,
  ): void {
    const ruled = (choices?.customRules ?? []).flatMap(({ action, pattern }) =>
      action.type === "remove" ? [pattern] : [],
    );
    const kept =
      choices === null ? null : this.guard.pathsKept(choices, taskId);
    const wanted = new Set([...patterns, ...ruled]);
    this.letGo(found, wanted);
    const searches = [...wanted]
      .filter((pattern) => !found.has(pattern))
      .map((pattern): PathSearch => {
        const matches = this.patterns.matcherOf(pattern);
        return {
          pattern,
          lookedFor: this.patterns.lookedFor(pattern),
          matches: (path) => matches(path) && kept?.holds(path) !== true,
        };
      });
    const looked = source.matching({
      taskId,
      searches,
      sizes: listing.sizes.get(taskId) ?? new Map(),
      isHeldInside,
    });
    for (const { pattern } of searches) {
      const own = looked.then((matched) => matched?.get(pattern) ?? null);
      found.set(pattern, own);
      const forget = () => found.delete(pattern);
      own.then((matched) => matched ?? forget(), forget);
    }
  }

  private letGo(found: Found, wanted: ReadonlySet<string>): void {
    const others = [...found.keys()].filter((pattern) => !wanted.has(pattern));
    for (const pattern of others.slice(0, -PATTERNS_HELD)) {
      found.delete(pattern);
    }
  }

  private async current(): Promise<Listing> {
    const last =
      (await this.listed.lastOf(KIND)) ?? (await this.firstListing());
    if (last === null) {
      return listingOf([]);
    }
    if (this.listing?.items !== last.items) {
      this.listing = listingOf(last.items);
    }
    return this.listing;
  }

  private async firstListing(): ReturnType<ListedKindsService["lastOf"]> {
    await this.sizes.measured();
    return this.listed.lastOf(KIND);
  }
}
