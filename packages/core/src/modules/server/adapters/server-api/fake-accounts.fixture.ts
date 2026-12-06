import type { FakeAccessLinks } from "@repo/core/modules/server/adapters/server-api/fake-access-links.fixture";
import type { FakeMemberDirectory } from "@repo/core/modules/server/adapters/server-api/fake-member-directory.fixture";
import {
  LINK_UNKNOWN,
  refused,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import {
  type FakeServerScript,
  readToken,
  sessionTokenOf,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type {
  Acceptance,
  Account,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type {
  AcceptAccessLinkRefusal,
  ServerAnswer,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";

export class FakeAccounts {
  private readonly joined: Account[] = [];
  private readonly newPasswords = new Map<string, string>();

  public constructor(
    private readonly links: FakeAccessLinks,
    private readonly members: FakeMemberDirectory,
  ) {}

  public reset({
    script,
    link,
    input,
  }: Acceptance): ServerAnswer<{ token: string }, AcceptAccessLinkRefusal> {
    const account =
      this.accountsOf(script).find(({ email }) => email === link.email) ?? null;
    if (account === null) {
      return LINK_UNKNOWN;
    }
    this.links.spend(link.token);
    this.newPasswords.set(account.email, input.password);
    return {
      ok: true,
      value: { token: sessionTokenOf(account.email, input) },
    };
  }

  public join({
    script,
    link,
    input,
  }: Acceptance): ServerAnswer<{ token: string }, AcceptAccessLinkRefusal> {
    const email = link.email ?? input.email;
    if (email === null) {
      return refused("email-required");
    }
    if (this.accountsOf(script).some((account) => account.email === email)) {
      return refused("email-taken");
    }
    this.links.spend(link.token);
    this.joined.push({
      email,
      password: input.password,
      role: link.kind === "first-admin" ? "owner" : "member",
    });
    return { ok: true, value: { token: sessionTokenOf(email, input) } };
  }

  public accountsOf(script: FakeServerScript): Account[] {
    return [...script.accounts, ...this.joined].map((account) => ({
      ...account,
      password: this.newPasswords.get(account.email) ?? account.password,
    }));
  }

  public accountOf(
    script: FakeServerScript,
    session: SessionKey,
  ): Account | null {
    const token = readToken(session.token);
    if (
      token === null ||
      script.session === "revoked" ||
      script.members.some(
        ({ id, email }) => email === token.email && this.members.isRemoved(id),
      )
    ) {
      return null;
    }
    return (
      this.accountsOf(script).find(({ email }) => email === token.email) ?? null
    );
  }
}
