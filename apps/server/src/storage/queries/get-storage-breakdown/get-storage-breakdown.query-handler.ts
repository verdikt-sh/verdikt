import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import {
  type StorageBreakdown,
  StorageBreakdownDomainService,
} from "~/storage/domain/services/storage-breakdown/storage-breakdown.domain-service";
import type { StoredShare } from "~/storage/domain/stored-kind";
import { GetStorageBreakdownQuery } from "~/storage/queries/get-storage-breakdown/get-storage-breakdown.query";
import type { GetStorageBreakdownResponseDto } from "~/storage/queries/get-storage-breakdown/get-storage-breakdown.response.dto";
import { StoredKindsService } from "~/storage/stored-kinds.service";
import { StoredTasksService } from "~/storage/stored-tasks.service";

const KEPT_MS = 600_000;

interface ReadBreakdown {
  at: number;
  breakdown: Promise<StorageBreakdown>;
}

@QueryHandler(GetStorageBreakdownQuery)
@Injectable()
export class GetStorageBreakdownQueryHandler implements IQueryHandler<GetStorageBreakdownQuery> {
  #latest: ReadBreakdown | null = null;

  public constructor(
    private readonly kinds: StoredKindsService,
    private readonly tasks: StoredTasksService,
    private readonly sorter: StorageBreakdownDomainService,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
  ) {}

  public async execute(
    _query: GetStorageBreakdownQuery,
  ): Promise<GetStorageBreakdownResponseDto> {
    const now = this.clock.now().getTime();
    if (this.#latest === null || now - this.#latest.at >= KEPT_MS) {
      this.#latest = { at: now, breakdown: this.read() };
    }
    try {
      return await this.#latest.breakdown;
    } catch (error) {
      this.#latest = null;
      throw error;
    }
  }

  private async read(): Promise<StorageBreakdown> {
    const shares: StoredShare[] = [];
    for (const kind of this.kinds.all()) {
      shares.push(...(await kind.shares()));
    }
    const taskIds = new Set(
      shares.flatMap(({ taskId }) => (taskId === null ? [] : [taskId])),
    );
    const [tasks, members] = await Promise.all([
      this.tasks.find([...taskIds]),
      this.accounts.directory(),
    ]);
    return this.sorter.sort({
      shares,
      tasks,
      names: new Map(members.map(({ id, name }) => [id, name])),
      now: this.clock.now(),
    });
  }
}
