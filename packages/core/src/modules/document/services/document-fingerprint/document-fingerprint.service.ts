import { basename } from "node:path";

import { Injectable } from "@nestjs/common";
import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import { LruMap } from "@repo/core/libs/cache/lru-map";
import type { DocumentResponseDto } from "@repo/core/modules/document/queries/list-documents/list-documents.response.dto";
import { FileContentService } from "@repo/core/modules/document/services/file-content/file-content.service";
import { withoutNumber } from "@repo/sdk/variant-path";

const KEPT_FINGERPRINTS = 2000;

type Unread = Omit<DocumentResponseDto, "fingerprint">;

interface Known {
  modifiedAt: string;
  fingerprint: string | null;
}

@Injectable()
export class DocumentFingerprintService {
  private readonly known = new LruMap<Known>(KEPT_FINGERPRINTS);

  public constructor(private readonly contents: FileContentService) {}

  public async ofNamesakes(
    taskId: string,
    files: readonly Unread[],
  ): Promise<ReadonlyMap<string, string | null>> {
    const named = Map.groupBy(files, ({ name }) =>
      withoutNumber(basename(name)),
    );
    const namesakes = [...named.values()].filter((same) => same.length > 1);
    return new Map(
      await inBatches(namesakes.flat(), {
        size: FILE_READS_AT_ONCE,
        map: async (file): Promise<[string, string | null]> => [
          file.path,
          await this.fingerprintOf(taskId, file),
        ],
      }),
    );
  }

  private async fingerprintOf(
    taskId: string,
    { path, modifiedAt }: Unread,
  ): Promise<string | null> {
    const key = `${taskId}/${path}`;
    const known = this.known.get(key);
    if (known?.modifiedAt === modifiedAt) {
      return known.fingerprint;
    }
    const fingerprint = await this.contents.fingerprintAt(taskId, path);
    this.known.set(key, { value: { modifiedAt, fingerprint }, size: 1 });
    return fingerprint;
  }
}
