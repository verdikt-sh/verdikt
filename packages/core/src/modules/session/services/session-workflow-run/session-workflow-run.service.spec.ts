import type { EventBus } from "@nestjs/cqrs";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { FakeWorkflowRunAdapter } from "@repo/core/modules/session/adapters/workflow-run/fake-workflow-run.adapter";
import type { SessionRepositoryPort } from "@repo/core/modules/session/database/session/session.repository.port";
import { WorkflowJournalDomainService } from "@repo/core/modules/session/domain/services/workflow-journal/workflow-journal.domain-service";
import { SessionWorkflowRunService } from "@repo/core/modules/session/services/session-workflow-run/session-workflow-run.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { beforeEach, describe, expect, it, vi } from "vitest";

const COPY = { stepRunId: "run:0", bytes: "x" };

describe("SessionWorkflowRunService", () => {
  let runs: FakeWorkflowRunAdapter;
  let logger: FakeLoggerAdapter;
  let service: SessionWorkflowRunService;

  beforeEach(() => {
    runs = new FakeWorkflowRunAdapter();
    logger = new FakeLoggerAdapter();
    service = new SessionWorkflowRunService(
      runs,
      {} as SessionRepositoryPort,
      {} as EventBus,
      new WorkflowJournalDomainService(),
      new LoggingService(logger),
    );
  });

  it("discards the copies left when the app starts", async () => {
    const path = await runs.placeScript(COPY);

    await service.onApplicationBootstrap();

    expect(runs.scriptOf(path)).toBeNull();
  });

  it("starts all the same when the copies left can't be removed", async () => {
    vi.spyOn(runs, "discardLeftovers").mockRejectedValue(new Error("EACCES"));

    await service.onApplicationBootstrap();

    expect(logger.entries).toContainEqual(
      expect.objectContaining({
        message: "the workflow copies left could not be removed",
      }),
    );
  });

  it("keeps the copy another session opened since, and removes it once that one closes", async () => {
    const path = await service.scriptOpened("before", COPY);
    await service.scriptOpened("after", COPY);

    await service.scriptClosed("before");
    expect(runs.scriptOf(path)).toBe("x");

    await service.scriptClosed("after");
    expect(runs.scriptOf(path)).toBeNull();
  });

  it("keeps the copy of a session that opens again while it closes", async () => {
    const path = await service.scriptOpened("one", COPY);

    const closed = service.scriptClosed("one");
    await service.scriptOpened("one", COPY);
    await closed;

    expect(runs.scriptOf(path)).toBe("x");
  });
});
