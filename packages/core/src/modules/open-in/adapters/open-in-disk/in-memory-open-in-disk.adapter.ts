import { normalize } from "node:path";

import { shownPath } from "@repo/core/libs/paths/shown-path";
import {
  FIRST_BYTES_LENGTH,
  type OpenInDiskPort,
} from "@repo/core/modules/open-in/adapters/open-in-disk/open-in-disk.port";
import type {
  InspectedPath,
  ResolvedPath,
} from "@repo/core/modules/open-in/domain/open-in/open-in.types";

export const IN_MEMORY_OPEN_IN_HOME = "/fake/home";

const MAX_LINKS = 40;

type FileFacts = Pick<InspectedPath, "isExecutable" | "firstBytes">;

type Entry =
  | ({ kind: "file" | "directory" } & FileFacts)
  | { kind: "link"; target: string };

const NO_FACTS: FileFacts = { isExecutable: false, firstBytes: "" };

export class InMemoryOpenInDiskAdapter implements OpenInDiskPort {
  private readonly entries = new Map<string, Entry>();

  public addFolder(path: string): void {
    this.entries.set(normalize(path), { kind: "directory", ...NO_FACTS });
  }

  public addFile(path: string, facts: Partial<FileFacts> = {}): void {
    this.entries.set(normalize(path), { kind: "file", ...NO_FACTS, ...facts });
  }

  public addLink(path: string, target: string): void {
    this.entries.set(normalize(path), { kind: "link", target });
  }

  public remove(path: string): void {
    this.entries.delete(normalize(path));
  }

  public async resolve(path: string): Promise<ResolvedPath | null> {
    const found = await this.inspect(path);
    return found && { real: found.real, kind: found.kind };
  }

  public inspect(path: string): Promise<InspectedPath | null> {
    let real = normalize(path);
    for (let hops = 0; hops < MAX_LINKS; hops += 1) {
      const entry = this.entries.get(real) ?? null;
      if (entry === null) {
        return Promise.resolve(null);
      }
      if (entry.kind !== "link") {
        return Promise.resolve({
          real,
          kind: entry.kind,
          isExecutable: entry.isExecutable,
          firstBytes: entry.firstBytes.slice(0, FIRST_BYTES_LENGTH),
        });
      }
      real = normalize(entry.target);
    }
    return Promise.resolve(null);
  }

  public shown(path: string): string {
    return shownPath({ path, home: IN_MEMORY_OPEN_IN_HOME });
  }
}
