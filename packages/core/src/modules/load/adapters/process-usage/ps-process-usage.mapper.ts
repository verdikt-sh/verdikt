import type { ProcessUsage } from "@repo/core/modules/load/adapters/process-usage/process-usage.port";

const KIB = 1024;
const NS_PER_SECOND = 1_000_000_000;
const SECONDS_PER_DAY = 86_400;
const SECONDS_PER_UNIT = 60;
const ROW = /^\s*(\d+)\s+(\S+)\s+(\d+)\s*$/u;
const DAYS = /^(\d+)-(.*)$/u;

export function parsePsUsage(output: string): ProcessUsage[] {
  return output.split("\n").flatMap((line) => {
    const match = ROW.exec(line);
    if (match === null) {
      return [];
    }
    const seconds = cpuSeconds(match[2] ?? "");
    return seconds === null
      ? []
      : [
          {
            pid: Number(match[1]),
            cpuNs: Math.round(seconds * NS_PER_SECOND),
            memoryBytes: Number(match[3]) * KIB,
          },
        ];
  });
}

function cpuSeconds(time: string): number | null {
  const days = DAYS.exec(time);
  const clock = days === null ? time : (days[2] ?? "");
  const units = clock.split(":").map(Number);
  if (units.some((unit) => !Number.isFinite(unit))) {
    return null;
  }
  const seconds = units.reduce(
    (total, unit) => total * SECONDS_PER_UNIT + unit,
    0,
  );
  return seconds + Number(days?.[1] ?? 0) * SECONDS_PER_DAY;
}
