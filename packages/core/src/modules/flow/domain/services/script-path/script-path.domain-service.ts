import { posix } from "node:path";

import { Injectable } from "@nestjs/common";

export interface NormalisedScriptPath {
  path: string;
  problem: string | null;
}

export const DEFAULT_SCRIPT_TIMEOUT_MS = 10 * 60 * 1000;

const SECOND_MS = 1000;
const UNIT_MS: Readonly<Record<string, number>> = {
  s: SECOND_MS,
  m: 60 * SECOND_MS,
  h: 60 * 60 * SECOND_MS,
};
const MAX_TIMEOUT_MS = 24 * 60 * 60 * SECOND_MS;
const TIMEOUT = /^(?<amount>\d+)(?<unit>[smh])$/u;
const RELATIVE_START = "./";

@Injectable()
export class ScriptPathDomainService {
  public normalised(
    written: string,
    key: "run" | "notify" = "run",
  ): NormalisedScriptPath {
    if (posix.isAbsolute(written)) {
      return this.refused(
        written,
        `a ${key}: path is relative to the flow's folder, not absolute`,
      );
    }
    if (!written.startsWith(RELATIVE_START)) {
      return this.refused(written, `a ${key}: path starts with ./`);
    }
    const path = posix.normalize(written);
    if (path === ".." || path.startsWith("../")) {
      return this.refused(
        written,
        `a ${key}: path stays inside the flow's folder, with no .. in it`,
      );
    }
    if (path === "." || path.endsWith("/")) {
      return this.refused(written, `a ${key}: path names a file`);
    }
    return { path, problem: null };
  }

  public timeoutMs(written: string): number | null {
    const groups = TIMEOUT.exec(written)?.groups ?? null;
    const unit = UNIT_MS[groups?.unit ?? ""] ?? null;
    if (groups === null || unit === null) {
      return null;
    }
    const timeout = Number(groups.amount) * unit;
    return timeout >= SECOND_MS && timeout <= MAX_TIMEOUT_MS ? timeout : null;
  }

  private refused(path: string, problem: string): NormalisedScriptPath {
    return { path, problem };
  }
}
