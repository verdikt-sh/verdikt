import { createHash } from "node:crypto";
import { basename, dirname, join } from "node:path";

import { SCRIPT_MAX_BYTES } from "@repo/core/libs/fs/script-file";
import {
  ABSENT_DIGEST,
  type FlowDiskPort,
  type FlowText,
  type NewFileInput,
  type ScriptAtInput,
  type ScriptBytes,
  type ScriptFound,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import {
  flowFileOf,
  stepTextsOf,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.schema";
import { FlowFileNameVO } from "@repo/core/modules/flow/domain/flow-file-name/flow-file-name.vo";
import type { FlowFileExtension } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type { FlowFile } from "@repo/core/modules/flow/domain/flow/flow.types";

export const FAKE_HOME = "/fake/home";

export interface FlowTextInput {
  name: string;
  text: string;
  extension?: FlowFileExtension;
}

export type FakeScriptEntry =
  | string
  | { link: string }
  | { folder: true }
  | { unreadable: true };

export class FakeFlowDiskAdapter implements FlowDiskPort {
  private readonly folders = new Map<string, Map<string, FlowTextInput>>();

  public readonly madeFolders = new Set<string>();

  private readonly scripts = new Map<string, FakeScriptEntry>();

  public putScripts(
    place: string,
    entries: Readonly<Record<string, FakeScriptEntry>>,
  ): void {
    for (const [path, entry] of Object.entries(entries)) {
      this.scripts.set(join(place, path), entry);
    }
  }

  public put(flowsFolder: string, files: readonly FlowTextInput[]): void {
    this.folders.set(
      flowsFolder,
      new Map(
        files.map((file) => [`${file.name}${file.extension ?? ".yaml"}`, file]),
      ),
    );
  }

  public home(): string {
    return FAKE_HOME;
  }

  public files(flowsFolder: string): Promise<FlowFile[]> {
    const files =
      this.folders.get(flowsFolder) ?? new Map<string, FlowTextInput>();
    return Promise.resolve(
      [...files].map(([file, { name, text }]) =>
        flowFileOf({ name, file }, text),
      ),
    );
  }

  public parsed({ file, text }: FlowText): FlowFile | null {
    const name = new FlowFileNameVO({ file }).flowName();
    return name === null ? null : flowFileOf({ name, file }, text);
  }

  public stepTexts({ text }: FlowText): string[] {
    return stepTextsOf(text);
  }

  public scriptAt(input: ScriptAtInput): Promise<ScriptFound> {
    const entry = this.entryAt(input);
    if (entry === null) {
      return Promise.resolve({ kind: "missing" });
    }
    if (typeof entry === "string") {
      return Promise.resolve({ kind: "file" });
    }
    return Promise.resolve({ kind: "link" in entry ? "link" : "other" });
  }

  public readScript(input: ScriptAtInput): Promise<ScriptBytes> {
    const entry = this.entryAt(input);
    if (typeof entry === "object" && entry !== null && "unreadable" in entry) {
      return Promise.resolve({ kind: "unreadable" });
    }
    if (typeof entry !== "string") {
      return this.scriptAt(input).then(({ kind }) => ({
        kind: kind === "file" ? "other" : kind,
      }));
    }
    const bytes = new TextEncoder().encode(entry);
    return Promise.resolve(
      bytes.length > SCRIPT_MAX_BYTES
        ? { kind: "too-big" }
        : { kind: "file", bytes },
    );
  }

  public digestOf(input: ScriptAtInput): Promise<string | null> {
    const entry = this.entryAt(input);
    if (entry === null) {
      return Promise.resolve(ABSENT_DIGEST);
    }
    return Promise.resolve(
      typeof entry === "string"
        ? createHash("sha256").update(entry).digest("hex")
        : null,
    );
  }

  public canReplace(input: ScriptAtInput): Promise<boolean> {
    const entry = this.entryAt(input);
    return Promise.resolve(
      entry === null || typeof entry === "string" || "link" in entry,
    );
  }

  public removeFile(input: ScriptAtInput): Promise<boolean> {
    const at = join(input.place, input.path);
    if (this.scripts.delete(at)) {
      return Promise.resolve(true);
    }
    const files = this.folders.get(dirname(at));
    return Promise.resolve(files?.delete(basename(at)) ?? false);
  }

  public makeFolder(path: string): Promise<boolean> {
    this.madeFolders.add(path);
    return Promise.resolve(true);
  }

  public createFile({ text = "", ...input }: NewFileInput): Promise<boolean> {
    if (this.entryAt(input) !== null) {
      return Promise.resolve(false);
    }
    const at = join(input.place, input.path);
    const fileName = new FlowFileNameVO({ file: basename(at) });
    const name = fileName.flowName();
    const extension = fileName.extension();
    if (name === null || extension === null) {
      this.scripts.set(at, text);
      return Promise.resolve(true);
    }
    const folder =
      this.folders.get(dirname(at)) ?? new Map<string, FlowTextInput>();
    folder.set(basename(at), { name, text, extension });
    this.folders.set(dirname(at), folder);
    return Promise.resolve(true);
  }

  private entryAt({ place, path }: ScriptAtInput): FakeScriptEntry | null {
    const at = join(place, path);
    const entry = this.scripts.get(at);
    if (entry !== undefined) {
      return entry;
    }
    const flowFile = this.folders.get(dirname(at))?.get(basename(at));
    if (flowFile !== undefined) {
      return flowFile.text;
    }
    const inside = [...this.scripts.keys()].some((key) =>
      key.startsWith(`${at}/`),
    );
    return inside ? { folder: true } : null;
  }
}
