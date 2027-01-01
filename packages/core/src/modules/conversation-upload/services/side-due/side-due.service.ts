import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import {
  FILE_READS_AT_ONCE,
  inBatches,
} from "@repo/core/libs/async/in-batches";
import {
  CONVERSATION_UPLOAD_REPOSITORY,
  type ConversationUploadRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository.port";
import {
  SIDE_UPLOAD_REPOSITORY,
  type SideUploadRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/side-upload/side-upload.repository.port";
import type { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import type { SideUploadAggregate } from "@repo/core/modules/conversation-upload/domain/side-upload/side-upload.aggregate";
import {
  DeviceStorageService,
  type HeldAmount,
} from "@repo/core/modules/device-storage/device-storage.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SessionService } from "@repo/core/modules/session/session.service";

interface DueFile {
  sessionId: string;
  bytes: number;
}

@Injectable()
export class SideDueService implements OnModuleInit {
  public constructor(
    @Inject(CONVERSATION_UPLOAD_REPOSITORY)
    private readonly uploads: ConversationUploadRepositoryPort,
    @Inject(SIDE_UPLOAD_REPOSITORY)
    private readonly sides: SideUploadRepositoryPort,
    private readonly server: ServerService,
    private readonly sessions: SessionService,
    private readonly storage: DeviceStorageService,
  ) {}

  public onModuleInit(): void {
    this.storage.holdWith({
      kind: "side",
      held: (orgId) => this.waiting(orgId),
    });
  }

  public async sessionsAmong(
    uploads: readonly ConversationUploadAggregate[],
  ): Promise<string[]> {
    const sending = new Set<string>();
    for (const orgId of new Set(uploads.map((upload) => upload.orgId))) {
      if (await this.storage.sends(orgId, "side")) {
        sending.add(orgId);
      }
    }
    const due = await this.dueAmong(
      uploads.filter(({ orgId }) => sending.has(orgId)),
    );
    return due.map(({ sessionId }) => sessionId);
  }

  private async waiting(orgId: string): Promise<HeldAmount> {
    const membership = await this.server.membership(orgId);
    if (membership === null) {
      return { count: 0, bytes: 0 };
    }
    const owner = { orgId, owner: membership.memberId };
    const files = await this.dueAmong(
      (await this.uploads.findAll()).filter((upload) =>
        upload.belongsTo(owner),
      ),
    );
    return {
      count: files.length,
      bytes: files.reduce((sum, { bytes }) => sum + bytes, 0),
    };
  }

  private async dueAmong(
    uploads: readonly ConversationUploadAggregate[],
  ): Promise<DueFile[]> {
    const asked = uploads.filter(
      ({ isFollowing, takesSides }) => isFollowing || takesSides,
    );
    const sides = Map.groupBy(
      await this.sides.findOfUploads(asked.map(({ id }) => id)),
      ({ uploadId }) => uploadId,
    );
    const due = await inBatches(asked, {
      size: FILE_READS_AT_ONCE,
      map: (upload) => this.dueOf(upload, sides.get(upload.id) ?? []),
    });
    return due.flat();
  }

  private async dueOf(
    upload: ConversationUploadAggregate,
    sides: readonly SideUploadAggregate[],
  ): Promise<DueFile[]> {
    const kept = await this.sessions.kept.whole(upload);
    const known = new Map(sides.map((side) => [side.path, side]));
    return (kept?.files ?? []).flatMap(({ path, hash, bytes }) => {
      const side = known.get(path) ?? null;
      const isDue =
        side?.isOf({ copyId: upload.copyId, hash }) !== true || side.isWaiting;
      return isDue ? [{ sessionId: upload.sessionId, bytes }] : [];
    });
  }
}
