import { Injectable } from "@nestjs/common";
import type {
  ClaudeEffort,
  ClaudeModel,
  ListedModel,
  MergedModels,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.types";
import {
  CLAUDE_EFFORT_SINCE,
  CLAUDE_EFFORTS,
  CLAUDE_MODELS,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-models.constants";
import type { KeptModelList } from "@repo/core/modules/claude-code/adapters/claude-model-list-store/claude-model-list-store.port";

const ONE_MILLION_CONTEXT = "[1m]";

function withoutLongContext(value: string): string {
  return value.endsWith(ONE_MILLION_CONTEXT)
    ? value.slice(0, -ONE_MILLION_CONTEXT.length)
    : value;
}

const MODEL_ID = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/u;

const MODEL_NAME = /^([A-Za-z]+) (\d+)(?:\.(\d+))?$/u;

interface ModelVersion {
  family: string;
  major: number;
  minor: number | null;
  text: string;
}

type Versioned = Pick<ListedModel, "value" | "displayName" | "resolvedModel">;

interface CurrentModel {
  model: ClaudeModel;
  version: ModelVersion | null;
}

function isSameVersion(
  first: ModelVersion,
  second: ModelVersion | null,
): boolean {
  return (
    second !== null &&
    first.family === second.family &&
    first.major === second.major &&
    first.minor === second.minor
  );
}

function versionOf(row: Versioned): ModelVersion | null {
  const read =
    MODEL_ID.exec(withoutLongContext(row.resolvedModel ?? row.value)) ??
    MODEL_NAME.exec(row.displayName);
  const [, family, major, minor] = read ?? [];
  if (family === undefined || major === undefined) {
    return null;
  }
  return {
    family: family.toLowerCase(),
    major: Number(major),
    minor: minor === undefined ? null : Number(minor),
    text: minor === undefined ? major : `${major}.${minor}`,
  };
}

function familyRank(version: ModelVersion | null): number {
  const rank = CLAUDE_MODELS.findIndex(
    (alias) => alias.value === version?.family,
  );
  return rank === -1 ? CLAUDE_MODELS.length : rank;
}

function newestFirst(
  first: ModelVersion | null,
  second: ModelVersion | null,
): number {
  if (first === null || second === null) {
    return Number(first === null) - Number(second === null);
  }
  return (
    familyRank(first) - familyRank(second) ||
    second.major - first.major ||
    (second.minor ?? 0) - (first.minor ?? 0)
  );
}

@Injectable()
export class ModelListService {
  public merged(kept: KeptModelList | null): MergedModels {
    if (kept === null) {
      return {
        models: CLAUDE_MODELS.map((alias) => ({ ...alias })),
        source: "aliases",
        hooksOff: false,
      };
    }
    const listed = kept.listing.models;
    const current = CLAUDE_MODELS.map((alias): CurrentModel => {
      const row = listed.find((one) => one.value === alias.value) ?? null;
      const version = row === null ? null : versionOf(row);
      const model = this.aliasOf(alias, {
        listed: row,
        version: kept.claude.version,
      });
      return {
        model: {
          ...model,
          resolvedModel:
            model.resolvedModel ?? this.resolvedAmong(listed, version),
        },
        version,
      };
    });
    const older = listed
      .filter(
        (row) =>
          !current.some(
            ({ model }) =>
              model.value === row.value ||
              (model.resolvedModel !== null &&
                model.resolvedModel === (row.resolvedModel ?? row.value)),
          ),
      )
      .map((row) => ({ row, version: this.versionAmong(current, row) }))
      .toSorted((first, second) => newestFirst(first.version, second.version))
      .map(({ row, version }) => this.olderOf(row, version));
    const models = this.namedApart(
      this.markedDefault([...current.map((alias) => alias.model), ...older], {
        defaultModel: kept.listing.defaultModel,
        current,
      }),
    );
    return {
      models,
      source: "claude-code",
      hooksOff: kept.listing.own?.hooksOff === true,
    };
  }

  public rowOf(model: string, merged: MergedModels): ClaudeModel | null {
    const wanted = withoutLongContext(model);
    return (
      merged.models.find((row) => row.value === model) ??
      merged.models.find((row) => row.value === wanted) ??
      merged.models.find((row) => row.resolvedModel === wanted) ??
      null
    );
  }

  public isOffered(model: string, merged: MergedModels): boolean {
    if (merged.source === "aliases") {
      return true;
    }
    const row = this.rowOf(model, merged);
    return row !== null && !row.disabled;
  }

  public effortUsed(
    wanted: ClaudeEffort,
    levels: readonly ClaudeEffort[],
  ): ClaudeEffort | null {
    const ordered = CLAUDE_EFFORTS.filter((level) => levels.includes(level));
    const atOrBelow = CLAUDE_EFFORTS.slice(
      0,
      CLAUDE_EFFORTS.indexOf(wanted) + 1,
    );
    return (
      ordered.findLast((level) => atOrBelow.includes(level)) ??
      ordered[0] ??
      null
    );
  }

  public reaches(version: string, level: ClaudeEffort): boolean {
    return this.reachesVersion(version, CLAUDE_EFFORT_SINCE[level]);
  }

  public reachesVersion(
    version: string,
    since: readonly [number, number, number],
  ): boolean {
    const parts = version
      .split(/[.\-+]/u)
      .slice(0, 3)
      .map(Number);
    for (const [index, wanted] of since.entries()) {
      const part = parts[index] ?? 0;
      if (part !== wanted) {
        return part > wanted;
      }
    }
    return true;
  }

  private aliasOf(
    alias: ClaudeModel,
    { listed, version }: { listed: ListedModel | null; version: string },
  ): ClaudeModel {
    if (listed === null) {
      return {
        ...alias,
        effortLevels: alias.effortLevels.filter((level) =>
          this.reaches(version, level),
        ),
      };
    }
    return {
      ...alias,
      effortLevels: listed.effortLevels,
      supportsFastMode: listed.supportsFastMode,
      disabled: listed.disabled,
      version: versionOf(listed)?.text ?? null,
      resolvedModel: listed.resolvedModel,
    };
  }

  private resolvedAmong(
    listed: readonly ListedModel[],
    version: ModelVersion | null,
  ): string | null {
    if (version === null) {
      return null;
    }
    const pointed = listed.find(
      (row) =>
        MODEL_ID.test(row.value) && isSameVersion(version, versionOf(row)),
    );
    return pointed === undefined
      ? null
      : (pointed.resolvedModel ?? pointed.value);
  }

  private versionAmong(
    current: readonly CurrentModel[],
    row: ListedModel,
  ): ModelVersion | null {
    return (
      versionOf(row) ??
      current.find(
        (alias) => alias.model.value === withoutLongContext(row.value),
      )?.version ??
      null
    );
  }

  private olderOf(row: ListedModel, version: ModelVersion | null): ClaudeModel {
    return {
      value: row.value,
      displayName: row.displayName,
      description: row.description,
      effortLevels: row.effortLevels,
      supportsFastMode: row.supportsFastMode,
      isDefault: false,
      disabled: row.disabled,
      version: version?.text ?? null,
      older: true,
      resolvedModel: row.resolvedModel,
    };
  }

  private markedDefault(
    models: readonly ClaudeModel[],
    {
      defaultModel,
      current,
    }: { defaultModel: string | null; current: readonly CurrentModel[] },
  ): ClaudeModel[] {
    if (defaultModel === null) {
      return [...models];
    }
    const wanted = withoutLongContext(defaultModel);
    const named = versionOf({
      value: wanted,
      displayName: "",
      resolvedModel: null,
    });
    const marked =
      models.find((model) => model.value === defaultModel) ??
      models.find((model) => model.value === wanted) ??
      models.find((model) => model.resolvedModel === wanted) ??
      current.find(
        ({ model, version }) =>
          model.resolvedModel === null &&
          version !== null &&
          isSameVersion(version, named),
      )?.model ??
      null;
    return models.map((model) =>
      model === marked ? { ...model, isDefault: true } : model,
    );
  }

  private namedApart(models: readonly ClaudeModel[]): ClaudeModel[] {
    const named = new Map<string, number>();
    for (const { displayName } of models) {
      named.set(displayName, (named.get(displayName) ?? 0) + 1);
    }
    return models.map((model) =>
      (named.get(model.displayName) ?? 0) > 1
        ? { ...model, description: model.value }
        : model,
    );
  }
}
