import { MissingTableException } from "~/libs/database/missing-table.exception";

const UNDEFINED_TABLE = "42P01";

function isMissingTable(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    Reflect.get(error, "code") === UNDEFINED_TABLE
  );
}

export async function namingMissingTable<T>(read: Promise<T>): Promise<T> {
  try {
    return await read;
  } catch (error) {
    throw isMissingTable(error) ? new MissingTableException(error) : error;
  }
}
