import { Injectable } from "@nestjs/common";
import type { HeldVersion } from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { ToolConfirm } from "@repo/core/modules/tool/domain/tool/tool.types";

const STRENGTH: Record<ToolConfirm, number> = { none: 0, once: 1, always: 2 };

@Injectable()
export class ToolHoldDomainService {
  public strongest(one: ToolConfirm, other: ToolConfirm): ToolConfirm {
    return STRENGTH[one] >= STRENGTH[other] ? one : other;
  }

  public covers(held: HeldVersion, now: HeldVersion): boolean {
    return (
      STRENGTH[now.confirm] >= STRENGTH[held.confirm] &&
      now.secrets.every((secret) => held.secrets.includes(secret))
    );
  }
}
