import { Injectable } from "@nestjs/common";
import type {
  ToolCaller,
  ToolGateVerdict,
  ToolQuestion,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";

export interface ToolGateState {
  caller: ToolCaller;
  isTrusted: boolean;
  secrets: {
    missing: readonly string[];
    unreadable: boolean;
    envFileUnreadable: boolean;
  };
  allowed: readonly ToolQuestion[];
}

const NOT_YET: Record<Exclude<ToolCaller["kind"], "person">, string> = {
  agent: "An agent cannot run a tool yet.",
  flow: "A flow cannot run a tool yet.",
};

const NOT_TRUSTED =
  "You have not trusted this version of the tool yet: read it, then run it from its page.";

@Injectable()
export class ToolGateDomainService {
  public verdictOf({
    caller,
    isTrusted,
    secrets,
  }: ToolGateState): ToolGateVerdict {
    if (caller.kind !== "person") {
      return { kind: "refuse", reason: NOT_YET[caller.kind] };
    }
    if (!isTrusted) {
      return { kind: "refuse", reason: NOT_TRUSTED };
    }
    return secrets.missing.length === 0
      ? { kind: "run" }
      : { kind: "fail", reason: this.shortfall(secrets) };
  }

  private shortfall({
    missing,
    unreadable,
    envFileUnreadable,
  }: ToolGateState["secrets"]): string {
    const names = `${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} missing.`;
    if (unreadable) {
      return `${names} Verdikt could not read the secrets kept on this device: unlock the keychain, or enter them again in Settings › Secrets.`;
    }
    return envFileUnreadable
      ? `${names} Verdikt could not read the .env of the project.`
      : names;
  }
}
