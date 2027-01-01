import { Inject, Injectable } from "@nestjs/common";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  CONVERSATION_UPLOAD_REPOSITORY,
  type ConversationUploadRepositoryPort,
} from "@repo/core/modules/conversation-upload/database/conversation-upload/conversation-upload.repository.port";
import { ConversationUploadAggregate } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.aggregate";
import type { ConversationUploadOwner } from "@repo/core/modules/conversation-upload/domain/conversation-upload/conversation-upload.types";
import {
  MOST_PAST_CONVERSATIONS,
  type PastPace,
  PastPaceDomainService,
  type PastTurn,
} from "@repo/core/modules/conversation-upload/domain/services/past-pace/past-pace.domain-service";
import {
  ConversationPastService,
  type PastConversation,
} from "@repo/core/modules/conversation-upload/services/conversation-past/conversation-past.service";
import {
  ConversationSendService,
  type Round,
} from "@repo/core/modules/conversation-upload/services/conversation-send/conversation-send.service";
import { SideUploadService } from "@repo/core/modules/conversation-upload/services/side-upload/side-upload.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { TaskService } from "@repo/core/modules/task/task.service";

@Injectable()
export class PastSendService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(CONVERSATION_UPLOAD_REPOSITORY)
    private readonly uploads: ConversationUploadRepositoryPort,
    private readonly past: ConversationPastService,
    private readonly sending: ConversationSendService,
    private readonly sides: SideUploadService,
    private readonly paces: PastPaceDomainService,
    private readonly tasks: TaskService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "conversation-upload" });
  }

  public async send(
    owner: ConversationUploadOwner,
    turn: PastTurn,
  ): Promise<"done" | "more"> {
    const pace = this.paces.ofPast(turn);
    for (let tried = 0; tried < MOST_PAST_CONVERSATIONS; tried += 1) {
      const conversation = await this.past.next(owner);
      if (conversation === null) {
        return "done";
      }
      if (pace.stops()) {
        break;
      }
      const sent = await this.sendPast(owner, { conversation, pace });
      if (sent === "stop") {
        return "done";
      }
      if (sent === "failed") {
        this.past.failed(owner);
      } else if (sent === "go-on") {
        this.past.settled(owner);
      }
    }
    return "more";
  }

  public async sendOne(
    owner: ConversationUploadOwner,
    { conversation, turn }: { conversation: PastConversation; turn: PastTurn },
  ): Promise<Round | "failed" | "paused"> {
    const sent = await this.sendPast(owner, {
      conversation,
      pace: this.paces.ofPast(turn),
    });
    if (sent === "go-on") {
      const upload = await this.uploads.findOfConversation(
        owner,
        conversation.conversationId,
      );
      if (upload !== null) {
        this.sides.caughtUp(upload);
      }
    }
    return sent;
  }

  public async startAgain(
    owner: ConversationUploadOwner,
    { conversationId }: PastConversation,
  ): Promise<void> {
    const upload = await this.uploads.findOfConversation(owner, conversationId);
    if (upload !== null) {
      this.sides.restarted(upload);
      await this.sending.change(upload, (at) => upload.restart(uuidV7(at), at));
    }
  }

  private async sendPast(
    owner: ConversationUploadOwner,
    { conversation, pace }: { conversation: PastConversation; pace: PastPace },
  ): Promise<Round | "failed" | "paused"> {
    try {
      if (
        (await this.tasks.sharedOwnerOf(conversation.taskId))?.orgId !==
        owner.orgId
      ) {
        return "go-on";
      }
      const known = await this.uploads.findOfConversation(
        owner,
        conversation.conversationId,
      );
      if (known?.state === "refused" || known?.state === "too-large") {
        return "go-on";
      }
      const file = await this.past.readable(conversation);
      if (file === null) {
        return "go-on";
      }
      if (file === conversation.file) {
        return await this.uploadOnce(
          await this.followed(owner, { known, kept: conversation }),
          pace,
        );
      }
      pace.asked();
      if (known !== null && !(await this.past.isAhead(file, known))) {
        await this.past.removeUnpacked(conversation);
        return "go-on";
      }
      return await this.uploadUnpacked(owner, {
        known,
        conversation,
        file,
        pace,
      });
    } catch (error) {
      this.logger.warn("a past conversation could not be uploaded", {
        conversationId: conversation.conversationId,
        err: error,
      });
      return "failed";
    }
  }

  private async uploadUnpacked(
    owner: ConversationUploadOwner,
    {
      known,
      conversation,
      file,
      pace,
    }: {
      known: ConversationUploadAggregate | null;
      conversation: PastConversation;
      file: string;
      pace: PastPace;
    },
  ): Promise<Round | "paused"> {
    const upload = await this.followed(owner, {
      known,
      kept: { ...conversation, file },
    });
    let round: Round | "paused" = "stop";
    try {
      round = await this.uploadOnce(upload, pace);
    } finally {
      if (round !== "paused") {
        await this.leaveUnpacked(upload, conversation);
      }
    }
    return round;
  }

  private async leaveUnpacked(
    upload: ConversationUploadAggregate,
    conversation: PastConversation,
  ): Promise<void> {
    if ((await this.uploads.getById(upload.id)) !== null) {
      await this.sending.change(upload, (at) =>
        upload.keptAgain(conversation, at),
      );
    }
    await this.past.removeUnpacked(conversation);
  }

  private async uploadOnce(
    upload: ConversationUploadAggregate,
    pace: PastPace,
  ): Promise<Round | "paused"> {
    const round = await this.sending.send(upload, pace);
    return round === "stop" && pace.isPaused ? "paused" : round;
  }

  private async followed(
    owner: ConversationUploadOwner,
    {
      known,
      kept,
    }: { known: ConversationUploadAggregate | null; kept: PastConversation },
  ): Promise<ConversationUploadAggregate> {
    const at = this.clock.now();
    if (known === null) {
      const upload = ConversationUploadAggregate.follow({
        id: uuidV7(at),
        owner,
        kept,
        copyId: uuidV7(at),
        at,
      });
      await this.uploads.save(upload);
      return upload;
    }
    if (known.file !== kept.file || !known.isFollowing) {
      await this.sending.change(known, (changedAt) =>
        known.keptAgain(kept, changedAt),
      );
    }
    return known;
  }
}
