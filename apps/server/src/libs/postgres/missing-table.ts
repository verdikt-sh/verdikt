const UNDEFINED_TABLE = "42P01";

export function isMissingTable(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    Reflect.get(error, "code") === UNDEFINED_TABLE
  );
}
