import type { AccountNamePort } from "@repo/core/modules/server/adapters/account-name/account-name.port";

export class FakeAccountNameAdapter implements AccountNamePort {
  public constructor(private readonly name: string | null = "Alex Martin") {}

  public read(): Promise<string | null> {
    return Promise.resolve(this.name);
  }
}
