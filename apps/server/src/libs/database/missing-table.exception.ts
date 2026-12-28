export class MissingTableException extends Error {
  public constructor(cause: unknown) {
    super("a table is read before the migrations created it", { cause });
    this.name = "MissingTableException";
  }
}
