import { Injectable } from "@nestjs/common";
import { inBatches } from "@repo/core/libs/async/in-batches";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { PERSONAL_SCOPE } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import {
  DeviceStorageNotAvailableException,
  RulePatternRefusedException,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.exceptions";
import {
  type CustomRuleMatch,
  type CustomRulePreview,
  type MatchedPaths,
  type StoredSize,
  type TaskStorageSource,
  type TaskWorktree,
  sizeOf,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import { DAY_MS } from "@repo/core/modules/device-storage/domain/services/keep-rule/keep-rule.domain-service";
import { RemovalGuardDomainService } from "@repo/core/modules/device-storage/domain/services/removal-guard/removal-guard.domain-service";
import {
  type PathMatcher,
  RulePatternDomainService,
} from "@repo/core/modules/device-storage/domain/services/rule-pattern/rule-pattern.domain-service";
import type {
  CustomRule,
  DeviceStorageChoices,
  NewCustomRule,
} from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import { RuleMatchesService } from "@repo/core/modules/device-storage/services/rule-matches/rule-matches.service";
import { StorageChoicesService } from "@repo/core/modules/device-storage/services/storage-choices/storage-choices.service";
import { StorageOverviewService } from "@repo/core/modules/device-storage/services/storage-overview/storage-overview.service";
import { StoredTasksService } from "@repo/core/modules/device-storage/services/stored-tasks/stored-tasks.service";
import { TaskStorageSourceService } from "@repo/core/modules/device-storage/services/task-storage-source/task-storage-source.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { patternRefusalOf } from "@repo/sdk/rule-pattern";

const SHOWN_MATCHES = 200;

export type RuleTiming = "due" | "now";

interface RuledWorktree {
  source: TaskStorageSource;
  worktree: TaskWorktree;
  timing: RuleTiming;
}

interface RulesAsked {
  choices: DeviceStorageChoices;
  worktree: TaskWorktree;
  timing: RuleTiming;
}

type PreviewedRule = Omit<NewCustomRule, "id">;

interface PreviewedWorktree {
  source: TaskStorageSource;
  choices: DeviceStorageChoices | null;
  worktree: TaskWorktree;
  rules: readonly PreviewedRule[];
}

interface RuleMatched {
  rule: PreviewedRule;
  files: CustomRuleMatch[];
  notIgnored: number;
}

function isInScope(
  { organisationId }: Pick<TaskWorktree, "organisationId">,
  scope: string,
): boolean {
  return (
    scope === "all" ||
    (scope === PERSONAL_SCOPE
      ? organisationId === null
      : organisationId === scope)
  );
}

function plus(one: StoredSize, other: StoredSize): StoredSize {
  return { bytes: one.bytes + other.bytes, count: one.count + other.count };
}

function previewOf(
  { pattern, scope }: PreviewedRule,
  matched: readonly RuleMatched[],
): CustomRulePreview {
  const found = matched.flatMap(({ files }) => files);
  return {
    pattern,
    scope,
    ...sizeOf(found),
    matches: found
      .toSorted(
        (one, other) =>
          other.bytes - one.bytes || one.path.localeCompare(other.path),
      )
      .slice(0, SHOWN_MATCHES),
    notIgnored: matched.reduce((sum, { notIgnored }) => sum + notIgnored, 0),
  };
}

const NOTHING: StoredSize = { bytes: 0, count: 0 };

const NO_PATHS: MatchedPaths = { files: [], notIgnored: 0 };

const LOOKED_IN_AT_ONCE = 2;

@Injectable()
export class CustomRulesService {
  public constructor(
    private readonly tasks: TaskStorageSourceService,
    private readonly held: StoredTasksService,
    private readonly choices: StorageChoicesService,
    private readonly matches: RuleMatchesService,
    private readonly patterns: RulePatternDomainService,
    private readonly guard: RemovalGuardDomainService,
    private readonly sizes: StorageOverviewService,
    private readonly clock: ClockService,
    private readonly logger: LoggingService,
  ) {}

  public async preview(
    rules: readonly PreviewedRule[],
  ): Promise<CustomRulePreview[]> {
    for (const { pattern } of rules) {
      const refusal = patternRefusalOf(pattern);
      if (refusal !== null) {
        throw new RulePatternRefusedException("The pattern cannot be used", {
          metadata: { refusal },
        });
      }
    }
    const { source } = this.tasks;
    if (source === null) {
      throw new DeviceStorageNotAvailableException(
        "The files of the tasks cannot be read",
      );
    }
    const choices = await this.choices.read();
    const read = await inBatches(await this.worktreesIn(source, "all"), {
      size: LOOKED_IN_AT_ONCE,
      map: (worktree) =>
        this.matchedIn({
          source,
          choices,
          worktree,
          rules: rules.filter(({ scope }) => isInScope(worktree, scope)),
        }),
    });
    const matched = Map.groupBy(read.flat(), ({ rule }) => rule);
    return rules.map((rule) => previewOf(rule, matched.get(rule) ?? []));
  }

  public async found(): Promise<StoredSize> {
    let total = NOTHING;
    await this.forEachWorktree(
      { timing: "now", atOnce: LOOKED_IN_AT_ONCE },
      async ({ source, worktree, timing }) => {
        const choices = await this.choices.read();
        if (choices === null || (await this.isHeld(worktree))) {
          return;
        }
        const { taskId } = worktree;
        const rules = this.rulesFor({ choices, worktree, timing });
        const patterns = rules.map(({ pattern }) => pattern);
        if (patterns.length === 0) {
          return;
        }
        const read = await this.matches.in({
          source,
          taskId,
          patterns,
          choices,
        });
        const kept = this.guard.pathsKept(choices, taskId);
        const leaving = read.files.filter(({ path }) => !kept.keeps(path));
        total = plus(total, sizeOf(leaving));
      },
    );
    return total;
  }

  public async remove(timing: RuleTiming): Promise<StoredSize> {
    let total = NOTHING;
    await this.forEachWorktree({ timing, atOnce: 1 }, async (ruled) => {
      const removed = await this.removeIn(ruled);
      if (removed.count > 0) {
        this.matches.removedIn(ruled.worktree.taskId);
      }
      total = plus(total, removed);
    });
    if (total.count > 0) {
      this.sizes.remeasure("ignored-files");
      this.logger.info("files a custom rule matches were removed", {
        bytes: total.bytes,
        count: total.count,
      });
    }
    return total;
  }

  private async matchedIn({
    source,
    choices,
    worktree,
    rules,
  }: PreviewedWorktree): Promise<RuleMatched[]> {
    const { taskId, taskTitle, isInUse, lastUsedAt } = worktree;
    const patterns = rules.flatMap(({ action, pattern }) =>
      action.type === "remove" ? [pattern] : [],
    );
    const ignored =
      patterns.length === 0
        ? null
        : await this.matches.each({ source, taskId, patterns, choices });
    const documents = rules.some(({ action }) => action.type === "never-send")
      ? await source.documents(taskId)
      : [];
    const kept = choices && this.guard.pathsKept(choices, taskId);
    return rules.map((rule) => {
      const { action, pattern } = rule;
      const matchesPattern = this.patterns.matcherOf(pattern);
      const { files, notIgnored } =
        action.type === "remove"
          ? (ignored?.get(pattern) ?? NO_PATHS)
          : {
              files: documents.filter(({ path }) => matchesPattern(path)),
              notIgnored: 0,
            };
      return {
        rule,
        notIgnored,
        files: files.map(({ path, bytes }) => ({
          path,
          bytes,
          taskId,
          taskTitle,
          isInUse,
          leavesAt:
            action.type === "remove" && !isInUse && kept?.keeps(path) === false
              ? lastUsedAt + action.unusedDays * DAY_MS
              : null,
        })),
      };
    });
  }

  private async removeIn({
    source,
    worktree,
    timing,
  }: RuledWorktree): Promise<StoredSize> {
    const { taskId } = worktree;
    const choices = await this.choices.read();
    const matches = choices && this.matcherFor({ choices, worktree, timing });
    if (choices === null || matches === null) {
      return NOTHING;
    }
    const asked = this.askedFor({ choices, worktree, timing });
    return source.remove({
      taskId,
      matches,
      isAsked: async () => {
        const now = await source.worktree(taskId);
        const read = await this.choices.read();
        return (
          now !== null &&
          read !== null &&
          !(await this.isHeld(now)) &&
          this.askedFor({ choices: read, worktree: now, timing }) === asked
        );
      },
    });
  }

  private async forEachWorktree(
    { timing, atOnce }: { timing: RuleTiming; atOnce: number },
    work: (ruled: RuledWorktree) => Promise<void>,
  ): Promise<void> {
    const { source } = this.tasks;
    const choices = await this.choices.read();
    const hasRules =
      choices?.customRules.some(({ action }) => action.type === "remove") ===
      true;
    if (source === null || !hasRules) {
      return;
    }
    const worktrees = await this.worktreesIn(source, "all");
    await inBatches(worktrees, {
      size: atOnce,
      map: async (worktree) => {
        try {
          await work({ source, worktree, timing });
        } catch (error) {
          this.logger.warn("a custom rule could not be applied in a worktree", {
            taskId: worktree.taskId,
            err: error,
          });
        }
      },
    });
  }

  private async worktreesIn(
    source: TaskStorageSource,
    scope: string,
  ): Promise<TaskWorktree[]> {
    return (await source.worktrees())
      .filter((worktree) => isInScope(worktree, scope))
      .toSorted((one, other) => one.lastUsedAt - other.lastUsedAt);
  }

  private matcherFor(asked: RulesAsked): PathMatcher | null {
    const matchers = this.rulesFor(asked).map(({ pattern }) =>
      this.patterns.matcherOf(pattern),
    );
    const kept = this.guard.pathsKept(asked.choices, asked.worktree.taskId);
    return matchers.length === 0
      ? null
      : (path) =>
          matchers.some((matches) => matches(path)) &&
          !kept.keeps(path) &&
          !kept.holds(path);
  }

  private async isHeld({ taskId }: TaskWorktree): Promise<boolean> {
    const held = await this.held.removalHeldAmong([
      { kind: "ignored-files", id: taskId },
    ]);
    return held.length > 0;
  }

  private askedFor(ruled: RulesAsked): string {
    return JSON.stringify([
      this.rulesFor(ruled),
      this.guard.pathPinsOf(ruled.choices, ruled.worktree.taskId),
    ]);
  }

  private rulesFor({ choices, worktree, timing }: RulesAsked): CustomRule[] {
    if (
      worktree.isInUse ||
      this.guard.isWorktreeKept(choices, worktree.taskId)
    ) {
      return [];
    }
    const now = this.clock.now().getTime();
    return choices.customRules.filter(
      ({ action, scope }) =>
        action.type === "remove" &&
        isInScope(worktree, scope) &&
        (timing === "now" ||
          worktree.lastUsedAt + action.unusedDays * DAY_MS <= now),
    );
  }
}
