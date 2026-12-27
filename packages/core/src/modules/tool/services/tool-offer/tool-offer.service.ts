import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { comparePaths } from "@repo/core/libs/paths/path-order";
import {
  TOOL_DISK_PORT,
  type ToolDiskPort,
} from "@repo/core/modules/tool/adapters/tool-disk/tool-disk.port";
import type {
  OfferedTool,
  ReadTool,
  ToolLevel,
  ToolsCommittedAt,
  ToolsReadAt,
} from "@repo/core/modules/tool/domain/tool/tool.types";
import {
  TOOLS_FOLDER,
  ToolFolderReadService,
} from "@repo/core/modules/tool/services/tool-folder-read/tool-folder-read.service";

@Injectable()
export class ToolOfferService {
  public constructor(
    @Inject(TOOL_DISK_PORT) private readonly disk: ToolDiskPort,
    private readonly folders: ToolFolderReadService,
  ) {}

  public async projectAt({
    root,
    commit,
  }: ToolsReadAt): Promise<OfferedTool[]> {
    if (root === this.disk.home()) {
      return [];
    }
    const committed =
      commit === null ? null : await this.committedAt({ root, commit });
    return (
      committed ??
      this.offered(await this.folders.read(join(root, TOOLS_FOLDER)), {
        level: "project",
        at: { root, commit: null },
      })
    );
  }

  public async committedAt({
    root,
    commit,
  }: ToolsCommittedAt): Promise<OfferedTool[] | null> {
    if (root === this.disk.home()) {
      return [];
    }
    const read = await this.folders.readAt({
      root,
      commit,
      folder: TOOLS_FOLDER,
    });
    return read === null
      ? null
      : this.offered(read, { level: "project", at: { root, commit } });
  }

  public async personal(): Promise<OfferedTool[]> {
    const root = this.disk.home();
    return this.offered(await this.folders.read(join(root, TOOLS_FOLDER)), {
      level: "personal",
      at: { root, commit: null },
    });
  }

  public merged(tools: readonly (readonly OfferedTool[])[]): OfferedTool[] {
    return [
      ...new Map(tools.flat().map((tool) => [tool.name, tool])).values(),
    ].toSorted((a, b) => comparePaths(a.name, b.name));
  }

  public changedBetween(
    before: readonly OfferedTool[],
    after: readonly OfferedTool[],
  ): Set<string> {
    const was = this.versionsOf(before);
    const is = this.versionsOf(after);
    return new Set(
      [...was.keys(), ...is.keys()].filter(
        (name) => was.get(name) !== is.get(name),
      ),
    );
  }

  private versionsOf(tools: readonly OfferedTool[]): Map<string, string> {
    return new Map(
      tools.map(({ name, fingerprint, files }) => [
        name,
        JSON.stringify([fingerprint, files]),
      ]),
    );
  }

  private offered(
    tools: readonly ReadTool[],
    { level, at }: { level: ToolLevel; at: ToolsReadAt },
  ): OfferedTool[] {
    return tools.map((read) => {
      const { name, files, helpers, header, problem, fingerprint } = read;
      return {
        name,
        level,
        fingerprint,
        files: [...files, ...helpers.map(({ path }) => path)].map(
          (path) => `${TOOLS_FOLDER}/${path}`,
        ),
        inputs: header.inputs,
        outputs: header.outputs,
        problem: problem?.reason ?? null,
        read,
        at,
      };
    });
  }
}
