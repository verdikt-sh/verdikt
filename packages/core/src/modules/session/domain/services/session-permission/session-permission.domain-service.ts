import { Injectable } from "@nestjs/common";
import {
  SESSION_PERMISSION_MODES,
  type SessionPermissionMode,
} from "@repo/core/modules/session/domain/session/session.types";

export interface StartingModeInput {
  asked: SessionPermissionMode | null;
  preferred: SessionPermissionMode;
  parent: SessionPermissionMode;
}

export type StartingMode =
  | { mode: SessionPermissionMode; allowed: null }
  | { mode: null; allowed: readonly SessionPermissionMode[] };

const NARROW_TO_WIDE = ["ask", "accept-edits", "auto", "full-access"] as const;

function rankOf(mode: SessionPermissionMode): number {
  return NARROW_TO_WIDE.findIndex((known) => known === mode);
}

@Injectable()
export class SessionPermissionDomainService {
  public isWider(
    mode: SessionPermissionMode,
    than: SessionPermissionMode,
  ): boolean {
    if (mode === than || mode === "ask" || than === "full-access") {
      return false;
    }
    return mode === "own" || than === "own" || rankOf(mode) > rankOf(than);
  }

  public startingMode({
    asked,
    preferred,
    parent,
  }: StartingModeInput): StartingMode {
    if (asked !== null) {
      return this.isWider(asked, parent)
        ? {
            mode: null,
            allowed: SESSION_PERMISSION_MODES.filter(
              (mode) => !this.isWider(mode, parent),
            ),
          }
        : { mode: asked, allowed: null };
    }
    const comparable =
      parent === "full-access" || (preferred !== "own" && parent !== "own");
    return {
      mode: comparable && !this.isWider(preferred, parent) ? preferred : parent,
      allowed: null,
    };
  }
}
