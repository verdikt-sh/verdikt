import { Injectable, type OnModuleInit } from "@nestjs/common";
import { CheckpointService } from "@repo/core/modules/checkpoint/checkpoint.service";
import {
  CheckpointRefDomainService,
  type CodeKept,
  VERDIKT_REFS,
} from "@repo/core/modules/checkpoint/domain/services/checkpoint-ref/checkpoint-ref.domain-service";
import {
  DeviceStorageService,
  type ListedItem,
  listedItem,
  type RemoveOne,
} from "@repo/core/modules/device-storage/device-storage.service";
import {
  type GitRefSize,
  GitService,
} from "@repo/core/modules/git/git.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";

type StoredRef = GitRefSize & CodeKept;

function newestOf(refs: readonly { at: number }[]): number {
  return refs.reduce((newest, { at }) => Math.max(newest, at), 0);
}

@Injectable()
export class CodeStorageService implements OnModuleInit {
  private reading: Promise<StoredRef[]> | null = null;

  public constructor(
    private readonly git: GitService,
    private readonly repos: RepoService,
    private readonly refs: CheckpointRefDomainService,
    private readonly checkpoints: CheckpointService,
    private readonly storage: DeviceStorageService,
  ) {}

  public onModuleInit(): void {
    this.storage.registerListed({
      name: "run-code",
      isSlow: true,
      items: () => this.runCode(),
      remove: () => this.removal("run-code"),
    });
    this.storage.registerListed({
      name: "uncommitted-files",
      isSlow: true,
      items: () => this.uncommitted(),
      remove: () => this.removal("uncommitted-files"),
    });
  }

  private async runCode(): Promise<ListedItem[]> {
    const code = (await this.read()).filter(({ kind }) => kind === "run-code");
    return [...Map.groupBy(code, ({ taskId }) => taskId)].map(
      ([taskId, refs]) => {
        const runs = new Set(
          refs.flatMap(
            ({ ref }) => this.refs.placeOf(taskId, ref)?.runKey ?? [],
          ),
        ).size;
        return listedItem({
          id: taskId,
          name:
            runs === 0
              ? "Code of runs"
              : `Code of ${String(runs)} ${runs === 1 ? "run" : "runs"}`,
          bytes: refs.reduce((sum, { bytes }) => sum + bytes, 0),
          taskId,
          writtenAt: newestOf(refs),
        });
      },
    );
  }

  private async uncommitted(): Promise<ListedItem[]> {
    const kept = (await this.read()).filter(
      ({ kind }) => kind === "uncommitted-files",
    );
    return [...Map.groupBy(kept, ({ taskId }) => taskId)].map(
      ([taskId, refs]) => {
        const files = refs.reduce((sum, ref) => sum + ref.files, 0);
        return listedItem({
          id: taskId,
          name: `${String(files)} ${files === 1 ? "file" : "files"}`,
          bytes: refs.reduce((sum, { bytes }) => sum + bytes, 0),
          taskId,
          writtenAt: newestOf(refs),
        });
      },
    );
  }

  private read(): Promise<StoredRef[]> {
    const reading =
      this.reading ??
      this.readRepos().finally(() => {
        this.reading = this.reading === reading ? null : this.reading;
      });
    this.reading = reading;
    return reading;
  }

  private async readRepos(): Promise<StoredRef[]> {
    const stored: StoredRef[] = [];
    for (const { root } of await this.repos.known()) {
      const refs = await this.git.refSizes({ root, prefix: VERDIKT_REFS });
      for (const size of refs ?? []) {
        const kept = this.refs.keptBy(size.ref);
        if (kept !== null) {
          stored.push({ ...size, ...kept });
        }
      }
    }
    return stored;
  }

  private async removal(kind: CodeKept["kind"]): Promise<RemoveOne> {
    const roots = (await this.repos.known()).map(({ root }) => root);
    const places = await this.checkpoints.keptIn(roots);
    return async ({ id }, isFree) => {
      const isRemoved = await this.checkpoints.removeKept(
        { taskId: id, kind },
        { places, isFree },
      );
      this.reading = null;
      return isRemoved;
    };
  }
}
