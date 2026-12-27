import { Injectable } from "@nestjs/common";
import {
  type OpenedFile,
  OpenInService,
} from "@repo/core/modules/open-in/open-in.service";
import type { GetToolResponseDto } from "@repo/core/modules/tool/queries/get-tool/get-tool.response.dto";
import type { ListToolGroupsResponseDto } from "@repo/core/modules/tool/queries/list-tool-groups/list-tool-groups.response.dto";
import {
  ToolCatalogService,
  type ToolFileRef,
  type ToolRef,
  type WatchToolsOptions,
} from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";

@Injectable()
export class ToolService {
  public constructor(
    private readonly catalog: ToolCatalogService,
    private readonly openIn: OpenInService,
  ) {}

  public groups(): Promise<ListToolGroupsResponseDto> {
    return this.catalog.groups();
  }

  public get(ref: ToolRef): Promise<GetToolResponseDto | null> {
    return this.catalog.get(ref);
  }

  public watchCatalog(
    options: WatchToolsOptions,
  ): AsyncGenerator<Record<string, never>> {
    return this.catalog.watch(options);
  }

  public async showFile(
    ref: ToolFileRef,
    program: "editor" | "file-manager",
  ): Promise<OpenedFile> {
    const path = await this.catalog.pathOf(ref);
    return program === "editor"
      ? this.openIn.openInEditor({ path })
      : this.openIn.reveal(path);
  }

  public remove(ref: ToolFileRef): Promise<void> {
    return this.catalog.remove(ref);
  }
}
