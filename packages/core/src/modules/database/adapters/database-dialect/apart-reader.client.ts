import { parentPort, workerData } from "node:worker_threads";

import Database from "better-sqlite3";

export interface ApartQuery {
  filename: string;
  sql: string;
  parameters: readonly unknown[];
}

const ROWS_AT_ONCE = 1000;

function isApartQuery(asked: unknown): asked is ApartQuery {
  return typeof asked === "object" && asked !== null && "filename" in asked;
}

function* rowsOf({
  filename,
  sql,
  parameters,
}: ApartQuery): Iterable<unknown[]> {
  const database = new Database(filename, { readonly: true });
  try {
    let rows: unknown[] = [];
    for (const row of database.prepare(sql).iterate(...parameters)) {
      rows.push(row);
      if (rows.length === ROWS_AT_ONCE) {
        yield rows;
        rows = [];
      }
    }
    yield rows;
  } finally {
    database.close();
  }
}

if (parentPort !== null && isApartQuery(workerData)) {
  for (const rows of rowsOf(workerData)) {
    parentPort.postMessage(rows, []);
  }
}
