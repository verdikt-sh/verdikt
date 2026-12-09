import { Injectable } from "@nestjs/common";
import type {
  CpuTime,
  RollUpFigures,
  LoadFigures,
  LoadSample,
  LoadMinuteFigures,
} from "@repo/core/modules/load/domain/load.types";

const PERCENT = 100;

function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 === 1
    ? upper
    : ((sorted[middle - 1] ?? 0) + upper) / 2;
}

function peak(values: readonly number[]): number {
  return values.reduce((highest, value) => Math.max(highest, value), 0);
}

@Injectable()
export class LoadRollUpDomainService {
  public cpuShare({
    previous,
    current,
    wallNs,
  }: {
    previous: CpuTime | null;
    current: CpuTime;
    wallNs: number;
  }): number {
    if (previous === null || wallNs <= 0 || current.cpuNs < previous.cpuNs) {
      return 0;
    }
    return ((current.cpuNs - previous.cpuNs) / wallNs) * PERCENT;
  }

  public minuteOf(samples: readonly LoadSample[]): LoadMinuteFigures {
    return {
      samples: samples.length,
      ...this.figures(
        samples.map((sample) => sample.cpu),
        samples.map((sample) => sample.memoryBytes),
      ),
    };
  }

  public rollUp(minutes: readonly LoadMinuteFigures[]): RollUpFigures {
    return {
      minutes: minutes.length,
      cpuMedian: median(minutes.map((minute) => minute.cpuMedian)),
      cpuPeak: peak(minutes.map((minute) => minute.cpuPeak)),
      memoryMedian: Math.round(
        median(minutes.map((minute) => minute.memoryMedian)),
      ),
      memoryPeak: peak(minutes.map((minute) => minute.memoryPeak)),
    };
  }

  public merge(
    written: LoadMinuteFigures,
    more: LoadMinuteFigures,
  ): LoadMinuteFigures {
    const samples = written.samples + more.samples;
    const weighed = (before: number, after: number): number =>
      samples === 0
        ? 0
        : (before * written.samples + after * more.samples) / samples;
    return {
      samples,
      cpuMedian: weighed(written.cpuMedian, more.cpuMedian),
      cpuPeak: Math.max(written.cpuPeak, more.cpuPeak),
      memoryMedian: Math.round(
        weighed(written.memoryMedian, more.memoryMedian),
      ),
      memoryPeak: Math.max(written.memoryPeak, more.memoryPeak),
    };
  }

  private figures(
    cpu: readonly number[],
    memory: readonly number[],
  ): LoadFigures {
    return {
      cpuMedian: median(cpu),
      cpuPeak: peak(cpu),
      memoryMedian: Math.round(median(memory)),
      memoryPeak: peak(memory),
    };
  }
}
