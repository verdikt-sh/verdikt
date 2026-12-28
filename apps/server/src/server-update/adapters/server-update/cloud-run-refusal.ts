const LOGGED_ANSWER_LENGTH = 500;

export class CloudRunRefusal extends Error {
  public constructor(
    public readonly status: number,
    answer: string,
  ) {
    super(
      `Google Cloud answered ${String(status)}: ${answer.slice(0, LOGGED_ANSWER_LENGTH)}`,
    );
  }
}
