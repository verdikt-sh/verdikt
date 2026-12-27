import { posix } from "node:path";

import { Injectable } from "@nestjs/common";
import { comparePaths } from "@repo/core/libs/paths/path-order";
import {
  SCRIPT_EXTENSIONS,
  type ScriptExtension,
  type ToolFileKind,
} from "@repo/core/modules/tool/domain/tool/tool.types";

const HELPER_START = "_";
const HIDDEN_START = ".";
const GENERATED: ReadonlySet<string> = new Set([
  "node_modules",
  "__pycache__",
  ".DS_Store",
]);
const PAGE_NAMES: ReadonlySet<string> = new Set(["new", "edit"]);

@Injectable()
export class ToolNameDomainService {
  public nameOf(path: string): string {
    return path.slice(0, path.length - posix.extname(path).length);
  }

  public extensionOf(path: string): ScriptExtension | null {
    const extension = posix.extname(path).toLowerCase();
    return SCRIPT_EXTENSIONS.find((known) => known === extension) ?? null;
  }

  public kindOf(path: string): ToolFileKind {
    const segments = path.split("/");
    if (segments.some((segment) => GENERATED.has(segment))) {
      return "ignored";
    }
    const special = segments.find(
      (segment) =>
        segment.startsWith(HELPER_START) || segment.startsWith(HIDDEN_START),
    );
    if (special !== undefined) {
      return special.startsWith(HELPER_START) ? "helper" : "ignored";
    }
    return this.extensionOf(path) === null ? "maybe-script" : "script";
  }

  public sharedNames(paths: readonly string[]): Map<string, string[]> {
    const byName = Map.groupBy(paths.toSorted(comparePaths), (path) =>
      this.nameOf(path),
    );
    return new Map([...byName].filter(([, files]) => files.length > 1));
  }

  public isReserved(name: string): boolean {
    return PAGE_NAMES.has(name.split("/", 1)[0] ?? "");
  }
}
