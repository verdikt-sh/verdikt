import { open, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";

import { shownPath } from "@repo/core/libs/paths/shown-path";
import {
  FIRST_BYTES_LENGTH,
  type OpenInDiskPort,
} from "@repo/core/modules/open-in/adapters/open-in-disk/open-in-disk.port";
import type {
  InspectedPath,
  ResolvedPath,
} from "@repo/core/modules/open-in/domain/open-in/open-in.types";

const EXECUTABLE_BITS = 0o111;

export class NodeOpenInDiskAdapter implements OpenInDiskPort {
  public async resolve(path: string): Promise<ResolvedPath | null> {
    try {
      const real = await realpath(path);
      const info = await stat(real);
      if (info.isDirectory()) {
        return { real, kind: "directory" };
      }
      return info.isFile() ? { real, kind: "file" } : null;
    } catch {
      return null;
    }
  }

  public async inspect(path: string): Promise<InspectedPath | null> {
    const resolved = await this.resolve(path);
    if (resolved?.kind !== "file") {
      return resolved && { ...resolved, isExecutable: false, firstBytes: "" };
    }
    try {
      const { mode } = await stat(resolved.real);
      return {
        ...resolved,
        isExecutable: (mode & EXECUTABLE_BITS) !== 0,
        firstBytes: await this.firstBytesOf(resolved.real),
      };
    } catch {
      return null;
    }
  }

  public shown(path: string): string {
    return shownPath({ path, home: homedir() });
  }

  private async firstBytesOf(path: string): Promise<string> {
    try {
      const file = await open(path);
      try {
        const { buffer, bytesRead } = await file.read({
          buffer: Buffer.alloc(FIRST_BYTES_LENGTH),
          position: 0,
        });
        return buffer.toString("latin1", 0, bytesRead);
      } finally {
        await file.close();
      }
    } catch {
      return "";
    }
  }
}
