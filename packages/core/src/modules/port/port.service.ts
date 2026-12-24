import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  PORT_RANGE_REPOSITORY,
  type PortRangeRepositoryPort,
} from "@repo/core/modules/port/database/port-range/port-range.repository.port";
import { PORT_RANGE_SIZE } from "@repo/core/modules/port/domain/port-range/port-range.aggregate";
import { PortNoneFreeException } from "@repo/core/modules/port/domain/port-range/port-range.exceptions";

export interface PortRange {
  base: number;
  size: number;
}

const LANE_KEY = "lane:";

@Injectable()
export class PortService {
  public constructor(
    @Inject(PORT_RANGE_REPOSITORY)
    private readonly ranges: PortRangeRepositoryPort,
    private readonly clock: ClockService,
  ) {}

  public async claim(taskId: string): Promise<PortRange> {
    const range = await this.ranges.claim({ taskId, at: this.clock.now() });
    if (range === null) {
      throw new PortNoneFreeException("every port range is taken", {
        metadata: { taskId },
      });
    }
    return { base: range.base, size: range.size };
  }

  public rangeSize(): number {
    return PORT_RANGE_SIZE;
  }

  public async find(taskId: string): Promise<PortRange | null> {
    const range = await this.ranges.getById(taskId);
    return range === null ? null : { base: range.base, size: range.size };
  }

  public async findEach(
    taskIds: readonly string[],
  ): Promise<Map<string, PortRange>> {
    const ranges = await this.ranges.findByIds(taskIds);
    return new Map(
      ranges.map(({ taskId, base, size }) => [taskId, { base, size }]),
    );
  }

  public async release(taskId: string): Promise<void> {
    const range = await this.ranges.getById(taskId);
    if (range !== null) {
      await this.ranges.delete(range);
    }
  }

  public claimLane(laneId: string): Promise<PortRange> {
    return this.claim(`${LANE_KEY}${laneId}`);
  }

  public findLane(laneId: string): Promise<PortRange | null> {
    return this.find(`${LANE_KEY}${laneId}`);
  }

  public async findEachLane(
    laneIds: readonly string[],
  ): Promise<Map<string, PortRange>> {
    const ranges = await this.findEach(
      laneIds.map((laneId) => `${LANE_KEY}${laneId}`),
    );
    return new Map(
      [...ranges].map(([key, range]) => [key.slice(LANE_KEY.length), range]),
    );
  }

  public releaseLane(laneId: string): Promise<void> {
    return this.release(`${LANE_KEY}${laneId}`);
  }
}
