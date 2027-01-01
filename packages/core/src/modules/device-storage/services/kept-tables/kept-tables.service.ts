import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  DATABASE_READER,
  type DatabaseReader,
} from "@repo/core/modules/database/database.module";
import type { DeviceKind } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";

const REUSED_MS = 60_000;

@Injectable()
export class KeptTablesService {
  private readonly kinds = new Map<string, DeviceKind>();
  private last: {
    sizes: ReturnType<DatabaseReader["sizes"]>;
    at: number;
  } | null = null;

  public constructor(
    @Inject(DATABASE_READER) private readonly database: DatabaseReader,
    private readonly clock: ClockService,
  ) {}

  public keeps(kind: DeviceKind, tables: readonly string[]): void {
    for (const table of tables) {
      if (this.kinds.has(table)) {
        throw new Error(`The table ${table} is counted by two device kinds`);
      }
      this.kinds.set(table, kind);
    }
  }

  public declared(): ReadonlyMap<string, DeviceKind> {
    return this.kinds;
  }

  public tablesOf(kind: DeviceKind): string[] {
    return [...this.kinds].flatMap(([table, owner]) =>
      owner === kind ? [table] : [],
    );
  }

  public async bytesOf(
    asked: readonly string[],
  ): Promise<ReadonlyMap<string, number>> {
    const { tables } = await this.sizes();
    return new Map(asked.map((table) => [table, tables.get(table) ?? 0]));
  }

  public readAgain(): void {
    this.last = null;
  }

  private sizes(): ReturnType<DatabaseReader["sizes"]> {
    const now = this.clock.now().getTime();
    if (this.last !== null && Math.abs(now - this.last.at) < REUSED_MS) {
      return this.last.sizes;
    }
    const last = { sizes: this.database.sizes(), at: now };
    this.last = last;
    last.sizes.catch(() => {
      this.last = this.last === last ? null : this.last;
    });
    return last.sizes;
  }
}
