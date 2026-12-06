import type { CommentService } from "@repo/core/modules/comment/comment.service";
import type { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceChangedEvent } from "@repo/core/modules/preference/domain/preference/preference-changed.event";
import { BoardEventsService } from "@repo/core/modules/team/services/board-events/board-events.service";
import type { BoardService } from "@repo/core/modules/team/services/board/board.service";
import type { MemberDocumentCopyService } from "@repo/core/modules/team/services/member-document-copy/member-document-copy.service";
import type { MemberTaskService } from "@repo/core/modules/team/services/member-task/member-task.service";
import { describe, expect, it, vi } from "vitest";

function boardEvents(): {
  events: BoardEventsService;
  checkViewer: ReturnType<typeof vi.fn>;
} {
  const checkViewer = vi.fn(() => Promise.resolve());
  const logger = { warn: vi.fn() };
  const events = new BoardEventsService(
    { checkViewer, resend: vi.fn() } as unknown as BoardService,
    {} as CommentService,
    { retryFailed: vi.fn() } as unknown as MemberTaskService,
    { wake: vi.fn() } as unknown as MemberDocumentCopyService,
    { child: () => logger } as unknown as LoggingService,
  );
  return { events, checkViewer };
}

describe("BoardEventsService", () => {
  it("has the board follow the organisation the page switched to", () => {
    const { events, checkViewer } = boardEvents();

    events.handle(new PreferenceChangedEvent("currentOrganisation"));

    expect(checkViewer).toHaveBeenCalledOnce();
  });

  it("leaves the board alone when another preference changes", () => {
    const { events, checkViewer } = boardEvents();

    events.handle(new PreferenceChangedEvent("theme"));

    expect(checkViewer).not.toHaveBeenCalled();
  });
});
