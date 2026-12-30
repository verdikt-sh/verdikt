import { Entity } from "@repo/core/libs/ddd/entity.base";
import type {
  CostsWho,
  ReceivedCosts,
} from "@repo/core/modules/cost/domain/cost-exchange/cost-exchange.types";

interface CostExchangeProps {
  memberId: string;
  who: CostsWho;
  cursor: number;
  receivedSince: Date | null;
  resentAt: Date | null;
  pulledAt: Date | null;
}

interface NewCostExchange {
  orgId: string;
  memberId: string;
  resentAt: Date | null;
  at: Date;
}

export class CostExchangeAggregate extends Entity<CostExchangeProps> {
  public static open({
    orgId,
    memberId,
    resentAt,
    at,
  }: NewCostExchange): CostExchangeAggregate {
    return new CostExchangeAggregate({
      id: orgId,
      props: {
        memberId,
        who: "me",
        cursor: 0,
        receivedSince: null,
        resentAt,
        pulledAt: null,
      },
      createdAt: at,
      updatedAt: at,
    });
  }

  public get orgId(): string {
    return this.id;
  }

  public get memberId(): string {
    return this.props.memberId;
  }

  public get who(): CostsWho {
    return this.props.who;
  }

  public get cursor(): number {
    return this.props.cursor;
  }

  public get receivedSince(): Date | null {
    return this.props.receivedSince;
  }

  public get pulledAt(): Date | null {
    return this.props.pulledAt;
  }

  public get resentAt(): Date | null {
    return this.props.resentAt;
  }

  public misses(resentAt: Date | null): boolean {
    return resentAt !== null && this.resentAt?.getTime() !== resentAt.getTime();
  }

  public cursorFor(who: CostsWho): number {
    return who === this.who ? this.cursor : 0;
  }

  public narrow(at: Date): void {
    this.props.who = "me";
    this.props.cursor = 0;
    this.touch(at);
  }

  public received(
    { who, cursor, slots }: Pick<ReceivedCosts, "cursor" | "slots" | "who">,
    at: Date,
  ): void {
    this.props.who = who;
    this.props.cursor = cursor;
    for (const { slotAt } of slots) {
      const since = this.props.receivedSince;
      this.props.receivedSince =
        since === null || slotAt < since ? slotAt : since;
    }
    this.checked(at);
  }

  public checked(at: Date): void {
    this.props.pulledAt = at;
    this.touch(at);
  }
}
