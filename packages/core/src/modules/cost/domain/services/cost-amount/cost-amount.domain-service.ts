import { Injectable } from "@nestjs/common";
import type {
  Amount,
  NotKnown,
  NotKnownReason,
} from "@repo/core/modules/cost/domain/cost-amount/cost-amount.types";
import type { CostLine } from "@repo/core/modules/cost/domain/cost-line/cost-line.types";
import type { Uncounted } from "@repo/core/modules/cost/domain/cost-report/cost-report.types";
import { CostWordingDomainService } from "@repo/core/modules/cost/domain/services/cost-wording/cost-wording.domain-service";

const NANOS_PER_USD = 1_000_000_000;

type TitleOf = (taskId: string) => string;

interface Missing {
  reason: NotKnownReason;
  line: CostLine;
  sessions: Set<string>;
}

@Injectable()
export class CostAmountDomainService {
  public constructor(private readonly wording: CostWordingDomainService) {}

  public usdOf(lines: readonly Pick<CostLine, "usdNanos">[]): number {
    return (
      lines.reduce((sum, { usdNanos }) => sum + usdNanos, 0) / NANOS_PER_USD
    );
  }

  public of(lines: readonly CostLine[], titleOf: TitleOf): Amount {
    let priced = 0;
    const missing = new Map<string, Missing>();
    for (const line of lines) {
      priced += line.replies - line.unpricedReplies;
      const reason = this.reasonOf(line);
      if (reason !== null) {
        this.miss(missing, { reason, line });
      }
    }
    return {
      usd: priced === 0 && missing.size > 0 ? null : this.usdOf(lines),
      notKnown: [...missing.values()].map((one) => this.viewOf(one, titleOf)),
    };
  }

  public uncountedIn(lines: readonly CostLine[]): Uncounted {
    const missing = new Set<string>();
    const priced = new Set<string>();
    for (const line of lines) {
      if (this.reasonOf(line) !== null) {
        missing.add(line.sessionId);
      }
      if (line.replies > line.unpricedReplies) {
        priced.add(line.sessionId);
      }
    }
    return {
      sessions: missing.size,
      partly: [...missing].filter((id) => priced.has(id)).length,
    };
  }

  private reasonOf({ gap, unpricedReplies }: CostLine): NotKnownReason | null {
    return gap ?? (unpricedReplies > 0 ? "no-price" : null);
  }

  private miss(
    missing: Map<string, Missing>,
    { reason, line }: Pick<Missing, "reason" | "line">,
  ): void {
    const model = reason === "no-price" ? (line.model ?? "") : "";
    const key = [reason, line.taskId, line.agent, model].join("\n");
    const known = missing.get(key) ?? { reason, line, sessions: new Set() };
    known.sessions.add(line.sessionId);
    missing.set(key, known);
  }

  private viewOf(
    { reason, line, sessions }: Missing,
    titleOf: TitleOf,
  ): NotKnown {
    return {
      reason,
      sessions: sessions.size,
      taskId: line.taskId,
      taskTitle: titleOf(line.taskId),
      agent: this.wording.agent(line.agent),
      model:
        reason === "no-price" && line.model !== null
          ? this.wording.model(line.model)
          : null,
    };
  }
}
