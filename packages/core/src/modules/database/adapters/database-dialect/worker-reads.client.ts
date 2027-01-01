import { Worker } from "node:worker_threads";

import type { ApartQuery } from "@repo/core/modules/database/adapters/database-dialect/apart-reader.client";
import type { CompiledQuery } from "kysely";

function readerUrl(): URL {
  const here = import.meta.url;
  return here.endsWith(".mjs")
    ? new URL("apart-reader.mjs", here)
    : new URL("apart-reader.client.ts", here);
}

export class WorkerReadsClient {
  public constructor(private readonly filename: string) {}

  public read<Row>(
    { sql, parameters }: CompiledQuery<Row>,
    take: (row: Row) => void,
  ): Promise<void> {
    const asked: ApartQuery = { filename: this.filename, sql, parameters };
    const reader = new Worker(readerUrl(), { workerData: asked, execArgv: [] });
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    reader.on("message", (rows: Row[]) => {
      try {
        rows.forEach(take);
      } catch (error) {
        reject(error);
        void reader.terminate();
      }
    });
    reader.on("error", reject);
    reader.on("exit", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`the database reader stopped with ${String(code)}`));
      }
    });
    return promise;
  }
}
