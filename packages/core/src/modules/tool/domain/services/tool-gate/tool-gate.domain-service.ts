import { Injectable } from "@nestjs/common";
import { ToolHoldDomainService } from "@repo/core/modules/tool/domain/services/tool-hold/tool-hold.domain-service";
import {
  isToolAsker,
  type ToolCaller,
  type ToolCallRules,
  type ToolGateVerdict,
  type ToolQuestion,
  type ToolTriggerCaller,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { ToolConfirm } from "@repo/core/modules/tool/domain/tool/tool.types";

export interface ToolGateState {
  caller: ToolCaller | ToolTriggerCaller;
  rules: ToolCallRules;
  fingerprint: string;
  confirm: ToolConfirm;
  isTrusted: boolean;
  isAllowedInTask: boolean;
  secrets: {
    missing: readonly string[];
    limited: readonly string[];
    unreadable: boolean;
    envFileUnreadable: boolean;
  };
  allowed: readonly ToolQuestion[];
}

const NOT_TRUSTED =
  "You have not trusted this version of the tool yet: read it, then run it from its page.";

@Injectable()
export class ToolGateDomainService {
  public constructor(private readonly holds: ToolHoldDomainService) {}

  public verdictOf(state: ToolGateState): ToolGateVerdict {
    const { caller, rules, fingerprint, isTrusted } = state;
    if (!isToolAsker(caller) && !isTrusted) {
      return { kind: "refuse", reason: NOT_TRUSTED };
    }
    if (!this.isAnswerable(state)) {
      return { kind: "fail", reason: this.shortfall(state.secrets) };
    }
    if (!isTrusted && !rules.flowTrusts && !this.isAllowed(state, "trust")) {
      return { kind: "ask", question: { kind: "trust", fingerprint } };
    }
    const confirm = this.confirmOf(state);
    if (confirm !== "none" && !this.isConfirmed(state, confirm)) {
      return {
        kind: "ask",
        question: { kind: "confirm", fingerprint, confirm },
      };
    }
    return this.secretsVerdictOf(state);
  }

  private isAnswerable({
    caller,
    secrets: { missing, limited, unreadable },
  }: ToolGateState): boolean {
    return (
      missing.length === 0 ||
      (isToolAsker(caller) && !unreadable && limited.length === 0)
    );
  }

  private secretsVerdictOf({
    fingerprint,
    secrets: {
      missing: [secret],
    },
  }: ToolGateState): ToolGateVerdict {
    return secret === undefined
      ? { kind: "run" }
      : { kind: "ask", question: { kind: "secret", fingerprint, secret } };
  }

  private confirmOf({ caller, rules, confirm }: ToolGateState): ToolConfirm {
    if (!isToolAsker(caller)) {
      return "none";
    }
    if (caller.kind === "flow" && rules.stepConfirms !== null) {
      return rules.stepConfirms ? "always" : "none";
    }
    return rules.flowTrusts
      ? this.holds.strongest(rules.confirmAtStart, confirm)
      : confirm;
  }

  private isConfirmed(state: ToolGateState, confirm: ToolConfirm): boolean {
    return (
      (confirm === "once" && state.isAllowedInTask) ||
      this.isAllowed(state, "confirm")
    );
  }

  private isAllowed(
    { allowed, fingerprint }: ToolGateState,
    kind: ToolQuestion["kind"],
  ): boolean {
    return allowed.some(
      (question) =>
        question.kind === kind && question.fingerprint === fingerprint,
    );
  }

  private shortfall({
    missing,
    limited,
    unreadable,
    envFileUnreadable,
  }: ToolGateState["secrets"]): string {
    const names = this.areMissing(missing);
    if (unreadable) {
      return `${names} Verdikt could not read the secrets kept on this device: unlock the keychain, or enter them again in Settings › Secrets.`;
    }
    if (limited.length > 0) {
      const them = limited.length === 1 ? "it" : "them";
      return `${names} Settings › Secrets keeps ${limited.join(", ")} for some flows only: let this tool use ${them} there.`;
    }
    return envFileUnreadable
      ? `${names} Verdikt could not read the .env of the project.`
      : names;
  }

  private areMissing(names: readonly string[]): string {
    return `${names.join(", ")} ${names.length === 1 ? "is" : "are"} missing.`;
  }
}
