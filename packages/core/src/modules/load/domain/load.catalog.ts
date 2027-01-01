import type { LoadMachine } from "@repo/core/modules/load/domain/load.types";
import { z } from "zod";

export const LOAD_SUBJECTS = ["app", "repo", "task"] as const;

export const LOAD_PARTS = [
  "all",
  "session",
  "script",
  "container",
  "other",
] as const;

export const LOAD_MACHINE = z.object({
  chip: z.string(),
  cores: z.number(),
  memoryBytes: z.number(),
  os: z.string(),
  osVersion: z.string(),
});

export const MINUTE_MS = 60_000;

export const HOUR_MS = 3_600_000;

export const DAY_MS = 86_400_000;

export class LoadTime {
  public static startOf(at: Date, unitMs: number): Date {
    return new Date(Math.floor(at.getTime() / unitMs) * unitMs);
  }

  public static minuteOf(at: Date): string {
    return LoadTime.startOf(at, MINUTE_MS).toISOString();
  }

  public static hourOf(at: Date): Date {
    return LoadTime.startOf(at, HOUR_MS);
  }
}

export class LoadMachines {
  public static of(reported: LoadMachine): LoadMachine {
    const { chip, cores, memoryBytes, os, osVersion } = reported;
    return { chip, cores, memoryBytes, os, osVersion };
  }
}

export interface PlayedName {
  name: string;
  isPersonal: boolean;
}

const LIST_SEPARATOR = ",";

const PERSONAL_MARK = "personal:";

const SHARED_MARK = "shared:";

export class PlayedNames {
  public static listed(played: readonly PlayedName[]): string {
    const names = played.map(
      ({ name, isPersonal }) =>
        `${isPersonal ? PERSONAL_MARK : SHARED_MARK}${name.replaceAll(LIST_SEPARATOR, "")}`,
    );
    return [...new Set(names)].toSorted().join(`${LIST_SEPARATOR} `);
  }

  public static sharedIn(list: string): string[] {
    return list
      .split(LIST_SEPARATOR)
      .map((name) => name.trim())
      .filter((name) => name.startsWith(SHARED_MARK))
      .map((name) => name.slice(SHARED_MARK.length).trim())
      .filter((name) => name !== "");
  }
}
