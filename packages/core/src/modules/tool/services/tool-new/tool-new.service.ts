import { join, posix } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  TOOL_DISK_PORT,
  type ToolDiskPort,
} from "@repo/core/modules/tool/adapters/tool-disk/tool-disk.port";
import { ToolLanguageDomainService } from "@repo/core/modules/tool/domain/services/tool-language/tool-language.domain-service";
import { ToolNameDomainService } from "@repo/core/modules/tool/domain/services/tool-name/tool-name.domain-service";
import {
  ToolFolderOutsideException,
  ToolNameRefusedException,
  ToolNameTakenException,
  ToolNotCreatedException,
  ToolNotFoundException,
} from "@repo/core/modules/tool/domain/tool/tool.exceptions";
import type {
  ReadTool,
  ScriptExtension,
  ToolLevel,
} from "@repo/core/modules/tool/domain/tool/tool.types";
import {
  ToolCatalogService,
  type ToolRef,
} from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import {
  ToolFolderReadService,
  TOOLS_FOLDER,
} from "@repo/core/modules/tool/services/tool-folder-read/tool-folder-read.service";

export interface ToolTarget extends ToolRef {
  level: ToolLevel;
  purpose: "new" | "change";
  dir: string;
  file: string;
  shown: string;
  others: string[];
}

interface ToolPlace {
  level: ToolLevel;
  dir: string;
  folder: string;
  shown: string;
  tools: readonly ReadTool[];
}

const FIRST_LANGUAGE: ScriptExtension = ".py";

@Injectable()
export class ToolNewService {
  public constructor(
    @Inject(TOOL_DISK_PORT) private readonly disk: ToolDiskPort,
    private readonly folders: ToolFolderReadService,
    private readonly names: ToolNameDomainService,
    private readonly languages: ToolLanguageDomainService,
    private readonly catalog: ToolCatalogService,
    private readonly repos: RepoService,
  ) {}

  public async newTargetOf(ref: ToolRef): Promise<ToolTarget> {
    return this.targetOf(ref, {
      place: await this.freePlaceOf(ref),
      path: ref.name,
      purpose: "new",
    });
  }

  public async changeTargetOf(ref: ToolRef): Promise<ToolTarget> {
    const place = await this.placeOf(ref);
    const tool = place.tools.find(({ name }) => name === ref.name);
    if (tool === undefined) {
      throw new ToolNotFoundException("no tool to change has this name", {
        metadata: { name: ref.name },
      });
    }
    return this.targetOf(ref, { place, path: tool.path, purpose: "change" });
  }

  public async createEmpty(ref: ToolRef): Promise<string> {
    const { folder, tools } = await this.freePlaceOf(ref);
    const extension = this.extensionBeside(ref.name, tools);
    const path = `${ref.name}${extension}`;
    const mark = this.languages.commentMarkOf(extension);
    const creation = await this.disk.create({
      folder,
      path,
      content: `${mark} Say in one sentence what this tool does.\n`,
    });
    const metadata = { name: ref.name };
    if (creation === "taken") {
      throw new ToolNameTakenException("a file already has this name", {
        metadata,
      });
    }
    if (creation === "outside") {
      throw new ToolFolderOutsideException(
        "the folder of a new tool leads out of the tools",
        { metadata },
      );
    }
    if (creation === "failed") {
      throw new ToolNotCreatedException("the file of a tool is not written", {
        metadata,
      });
    }
    this.catalog.changed();
    return join(folder, path);
  }

  private targetOf(
    { repoId, name }: ToolRef,
    {
      place: { level, dir, folder, shown, tools },
      path,
      purpose,
    }: { place: ToolPlace; path: string; purpose: ToolTarget["purpose"] },
  ): ToolTarget {
    return {
      repoId,
      name,
      level,
      purpose,
      dir,
      file: join(folder, path),
      shown: `${shown}/${path}`,
      others: tools.map((tool) => tool.name).filter((other) => other !== name),
    };
  }

  private async freePlaceOf(ref: ToolRef): Promise<ToolPlace> {
    if (!this.names.canBeNew(ref.name)) {
      throw new ToolNameRefusedException("a tool name is not valid", {
        metadata: { name: ref.name },
      });
    }
    const place = await this.placeOf(ref);
    if (place.tools.some(({ name }) => name.toLowerCase() === ref.name)) {
      throw new ToolNameTakenException("a tool already has this name here", {
        metadata: { name: ref.name },
      });
    }
    return place;
  }

  private async placeOf({ repoId }: ToolRef): Promise<ToolPlace> {
    const home = this.disk.home();
    const root = repoId === null ? home : (await this.repos.get(repoId)).root;
    const folder = join(root, TOOLS_FOLDER);
    const isPersonal = repoId === null;
    return {
      level: isPersonal ? "personal" : "project",
      dir: isPersonal ? join(home, posix.dirname(TOOLS_FOLDER)) : root,
      folder,
      shown: isPersonal ? `~/${TOOLS_FOLDER}` : TOOLS_FOLDER,
      tools: await this.folders.read(folder),
    };
  }

  private extensionBeside(
    name: string,
    tools: readonly ReadTool[],
  ): ScriptExtension {
    const beside = tools.filter(
      (tool) => posix.dirname(tool.name) === posix.dirname(name),
    );
    const counted = Map.groupBy(
      (beside.length === 0 ? tools : beside)
        .map(({ path }) => this.names.extensionOf(path))
        .filter((extension) => extension !== null),
      (extension) => extension,
    );
    const [most] = [...counted].toSorted(
      ([, one], [, other]) => other.length - one.length,
    );
    return most?.[0] ?? FIRST_LANGUAGE;
  }
}
