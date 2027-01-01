import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { ServerSendRules } from "@repo/core/modules/server/domain/server/server-sending.types";

type SentRules = Pick<ServerSendRules, "rules" | "full">;

export type SendRulesProps = ServerSendRules;

export interface SendRulesRead {
  orgId: string;
  read: ServerSendRules;
  at: Date;
}

function byKind(one: { kind: string }, other: { kind: string }): number {
  return one.kind.localeCompare(other.kind);
}

function ordered({ rules, full }: SentRules): SentRules {
  return {
    rules: rules.map(({ kind, rule }) => ({ kind, rule })).toSorted(byKind),
    full: full.toSorted(),
  };
}

export class SendRulesAggregate extends Entity<SendRulesProps> {
  public static of({ orgId, read, at }: SendRulesRead): SendRulesAggregate {
    return new SendRulesAggregate({
      id: orgId,
      props: { ...ordered(read), revision: read.revision },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get orgId(): string {
    return this.id;
  }

  public get rules(): SendRulesProps["rules"] {
    return this.props.rules;
  }

  public get full(): readonly string[] {
    return this.props.full;
  }

  public get revision(): number {
    return this.props.revision;
  }

  public followed(read: ServerSendRules, at: Date): SendRulesAggregate | null {
    const isSame =
      read.revision === this.props.revision &&
      JSON.stringify(ordered(read)) === JSON.stringify(ordered(this.props));
    return isSame
      ? null
      : new SendRulesAggregate({
          id: this.id,
          props: { ...ordered(read), revision: read.revision },
          createdAt: this.createdAt,
          updatedAt: at,
        });
  }
}
