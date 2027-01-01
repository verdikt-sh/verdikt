import {
  type Denied,
  refused,
  type Unidentified,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import { memberIdOf } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import type { Granted } from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type { ForbiddenRefusal } from "@repo/core/modules/server/domain/server/server-answer.types";
import type {
  MemberSendCoverage,
  SendReport,
  SendRuleChange,
  SendRuleSet,
  ServerSendingPort,
  ServerSendRules,
  SetSendRuleRefusal,
} from "@repo/core/modules/server/domain/server/server-sending.types";
import type {
  ServerAnswer,
  SessionKey,
} from "@repo/core/modules/server/domain/server/server.types";
import {
  canRequire,
  SEND_KINDS,
  type SendRule,
  sendRuleOf,
} from "@repo/server-contract/send-rule";

export class FakeSendingShelf implements ServerSendingPort {
  private readonly set = new Map<string, SendRule>();
  private readonly told = new Map<string, readonly SendReport[]>();
  private changes = 0;

  public constructor(
    private readonly readers: {
      actor: (session: SessionKey) => Promise<Granted | Denied>;
      member: (session: SessionKey) => Promise<Granted | Unidentified>;
    },
  ) {}

  public async rules(
    session: SessionKey,
  ): Promise<ServerAnswer<ServerSendRules>> {
    const granted = await this.readers.member(session);
    if ("failure" in granted) {
      return granted;
    }
    const { rules, full, revision } = granted.script.sending;
    return {
      ok: true,
      value: {
        rules: SEND_KINDS.map((kind) => ({
          kind,
          rule: this.set.get(kind) ?? sendRuleOf(kind, rules),
        })),
        full,
        revision: revision + this.changes,
      },
    };
  }

  public async setRule(
    session: SessionKey,
    { kind, rule, revision }: SendRuleChange,
  ): Promise<ServerAnswer<SendRuleSet, SetSendRuleRefusal>> {
    const granted = await this.readers.actor(session);
    if ("failure" in granted) {
      return granted;
    }
    if (rule === "required" && !canRequire(kind)) {
      return refused("rule-refused");
    }
    if (granted.script.sending.revision + this.changes !== revision) {
      return refused("rule-changed");
    }
    this.set.set(kind, rule);
    this.changes += 1;
    return { ok: true, value: { revision: revision + 1 } };
  }

  public async report(
    session: SessionKey,
    sends: readonly SendReport[],
  ): Promise<ServerAnswer<null>> {
    const granted = await this.readers.member(session);
    if ("failure" in granted) {
      return granted;
    }
    this.told.set(memberIdOf(granted.account.email), sends);
    return { ok: true, value: null };
  }

  public async coverage(
    session: SessionKey,
  ): Promise<ServerAnswer<MemberSendCoverage[], ForbiddenRefusal>> {
    const granted = await this.readers.actor(session);
    if ("failure" in granted) {
      return granted;
    }
    return {
      ok: true,
      value: granted.script.members.map(({ id, name }) => {
        const told = this.told.get(id) ?? [];
        return {
          memberId: id,
          name,
          kinds: SEND_KINDS.map((kind) => {
            const said = told.find((one) => one.kind === kind) ?? null;
            return {
              kind,
              coverage:
                said === null
                  ? ("not-known" as const)
                  : said.sends
                    ? ("sends" as const)
                    : ("does-not" as const),
            };
          }),
        };
      }),
    };
  }
}
