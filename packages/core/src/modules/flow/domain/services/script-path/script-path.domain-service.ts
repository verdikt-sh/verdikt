import { posix } from "node:path";

import { Injectable } from "@nestjs/common";
import { writtenDurationMs } from "@repo/core/libs/text/written-duration";

export interface NormalisedScriptPath {
  path: string;
  problem: string | null;
}

export const DEFAULT_SCRIPT_TIMEOUT_MS = 10 * 60 * 1000;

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
    return writtenDurationMs(written);
  }

  private refused(path: string, problem: string): NormalisedScriptPath {
    return { path, problem };
  }
}
