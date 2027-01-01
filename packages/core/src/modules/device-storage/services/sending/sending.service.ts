import { Inject, Injectable } from "@nestjs/common";
import {
  VersionedJsonException,
  VersionedJsonFromNewerVersionException,
} from "@repo/core/libs/exceptions/exception";
import {
  SEND_RULES_REPOSITORY,
  type SendRulesRepositoryPort,
} from "@repo/core/modules/device-storage/database/send-rules/send-rules.repository.port";
import { SendRulesAggregate } from "@repo/core/modules/device-storage/domain/send-rules/send-rules.aggregate";
import { StorageChoicesService } from "@repo/core/modules/device-storage/services/storage-choices/storage-choices.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SEND_RULES_FEATURE } from "@repo/server-contract/protocol";
import {
  resolveSend,
  SEND_KINDS,
  type SendAnswer,
  type SendKind,
  sendRuleOf,
  type SendRules,
} from "@repo/server-contract/send-rule";

export type { SendKind };

export interface SendingAnswer extends Omit<SendAnswer, "decidedBy"> {
  decidedBy: SendAnswer["decidedBy"] | "unreadable";
  isFull: boolean;
}

type HeldRules = SendRulesAggregate | "unreadable" | null;

function forEverySendKind<Value>(
  of: (kind: SendKind) => Value,
): Record<SendKind, Value> {
  return {
    documents: of("documents"),
    costs: of("costs"),
    conversations: of("conversations"),
    side: of("side"),
    usage: of("usage"),
    frictions: of("frictions"),
    load: of("load"),
  };
}

function unreadAnswer(kind: SendKind): SendingAnswer {
  return {
    sends: false,
    rule: sendRuleOf(kind, {}),
    decidedBy: "unreadable",
    isFull: false,
  };
}

const NOTHING_SENT = forEverySendKind(() => false);

@Injectable()
export class SendingService {
  private readonly held = new Map<string, HeldRules>();
  private readonly readIn = new Map<string, number>();

  public constructor(
    @Inject(SEND_RULES_REPOSITORY)
    private readonly rules: SendRulesRepositoryPort,
    private readonly choices: StorageChoicesService,
    private readonly server: ServerService,
    private readonly logger: LoggingService,
  ) {}

  public async sends(orgId: string | null, kind: SendKind): Promise<boolean> {
    return (await this.answer(orgId, kind)).sends;
  }

  public async takes(orgId: string | null, kind: SendKind): Promise<boolean> {
    const { sends, isFull } = await this.answer(orgId, kind);
    return sends && !isFull && orgId !== null && this.areRulesFresh(orgId);
  }

  public async areRulesRead(orgId: string): Promise<boolean> {
    return !this.isUnread(orgId, await this.rulesOf(orgId));
  }

  public areRulesFresh(orgId: string): boolean {
    const reach = this.server.reachOf(orgId);
    return (
      reach !== null &&
      (this.server.offers(orgId, SEND_RULES_FEATURE)
        ? this.readIn.get(orgId) === reach.id
        : reach.knowsOffer)
    );
  }

  public readDuring(orgId: string, reachId: number): void {
    this.readIn.set(orgId, reachId);
  }

  public async answer(
    orgId: string | null,
    kind: SendKind,
  ): Promise<SendingAnswer> {
    const { [kind]: answer } = await this.answers(orgId);
    return answer;
  }

  public async answers(
    orgId: string | null,
  ): Promise<Record<SendKind, SendingAnswer>> {
    const held = orgId === null ? null : await this.rulesOf(orgId);
    const choices = orgId === null ? null : await this.choices.read();
    const full = held instanceof SendRulesAggregate ? held.full : [];
    const rules = held === "unreadable" ? {} : this.named(held);
    const isUnread = orgId !== null && this.isUnread(orgId, held);
    return forEverySendKind((kind) => {
      if (isUnread) {
        return unreadAnswer(kind);
      }
      const answer = resolveSend({
        kind,
        isPersonal: orgId === null,
        rules,
        own:
          choices === null
            ? NOTHING_SENT
            : (choices.organisations[orgId ?? ""]?.send ?? {}),
        defaults: choices?.defaults.send ?? {},
      });
      return {
        ...answer,
        ...(choices === null && answer.decidedBy === "own"
          ? { decidedBy: "unreadable" }
          : {}),
        isFull: full.includes(kind),
      };
    });
  }

  public async shownAnswers(
    orgId: string,
  ): Promise<Record<SendKind, SendingAnswer>> {
    return this.server.releaseOf(orgId) === null &&
      (await this.rulesOf(orgId)) === null
      ? forEverySendKind(unreadAnswer)
      : this.answers(orgId);
  }

  public async rulesOf(orgId: string): Promise<HeldRules> {
    const known = this.held.get(orgId);
    if (known !== undefined) {
      return known;
    }
    const read = await this.read(orgId);
    const meanwhile = this.held.get(orgId);
    if (meanwhile !== undefined) {
      return meanwhile;
    }
    this.held.set(orgId, read);
    return read;
  }

  public async keep(rules: SendRulesAggregate): Promise<void> {
    await this.rules.save(rules);
    this.held.set(rules.orgId, rules);
  }

  public async forget(orgId: string): Promise<void> {
    await this.rules.forget(orgId);
    this.held.set(orgId, null);
  }

  private isUnread(orgId: string, held: HeldRules): boolean {
    return (
      held === "unreadable" ||
      (held === null && this.server.offers(orgId, SEND_RULES_FEATURE))
    );
  }

  private named(held: SendRulesAggregate | null): SendRules {
    const rules = new Map(held?.rules.map(({ kind, rule }) => [kind, rule]));
    return Object.fromEntries(
      SEND_KINDS.flatMap((kind) => {
        const rule = rules.get(kind);
        return rule === undefined ? [] : [[kind, rule]];
      }),
    );
  }

  private async read(orgId: string): Promise<HeldRules> {
    try {
      return await this.rules.getById(orgId);
    } catch (error) {
      if (
        !(
          error instanceof VersionedJsonException ||
          error instanceof VersionedJsonFromNewerVersionException
        )
      ) {
        throw error;
      }
      this.logger.error(
        "the send rules of an organisation are unreadable, nothing is sent until they are read again",
        { orgId, err: error },
      );
      return "unreadable";
    }
  }
}
