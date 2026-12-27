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
const GENERATED: ReadonlySet<string> = new Set(["__pycache__", ".DS_Store"]);
const PACKAGES = "node_modules";
const NEW_NAME = /^[a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9-]*)+$/u;
const NEW_NAME_MAX_LENGTH = 64;
const MODULE =
  /\.(?:cjs|mts|cts|jsx|tsx|bash|zsh|ksh|fish|pl|pm|php|lua|pyc|pyw|pyd|so|node|wasm|bundle)$/iu;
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

  public isPackages(path: string): boolean {
    return posix.basename(path).toLowerCase() === PACKAGES;
  }

  public kindOf(path: string): ToolFileKind {
    const segments = path.split("/");
    if (segments.some((segment) => GENERATED.has(segment))) {
      return "ignored";
    }
    const packages = segments.findIndex((segment) => this.isPackages(segment));
    if (packages !== -1) {
      return packages === segments.length - 1 && !this.isHidden(segments)
        ? "packages"
        : "ignored";
    }
    const special = segments.find(
      (segment) =>
        segment.startsWith(HELPER_START) || segment.startsWith(HIDDEN_START),
    );
    if (special !== undefined) {
      return special.startsWith(HELPER_START) ? "helper" : "ignored";
    }
    if (this.extensionOf(path) !== null) {
      return "script";
    }
    return MODULE.test(path) ? "module" : "maybe-script";
  }

  private isHidden(segments: readonly string[]): boolean {
    const special = segments.find(
      (segment) =>
        segment.startsWith(HELPER_START) || segment.startsWith(HIDDEN_START),
    );
    return special?.startsWith(HIDDEN_START) === true;
  }

  public sharedNames(paths: readonly string[]): Map<string, string[]> {
    const byName = Map.groupBy(paths.toSorted(comparePaths), (path) =>
      this.nameOf(path),
    );
    return new Map([...byName].filter(([, files]) => files.length > 1));
  }

  public canBeNew(name: string): boolean {
    return (
      name.length <= NEW_NAME_MAX_LENGTH &&
      NEW_NAME.test(name) &&
      !this.isReserved(name)
    );
  }

  public isReserved(name: string): boolean {
    return PAGE_NAMES.has(name.split("/", 1)[0] ?? "");
  }
}
