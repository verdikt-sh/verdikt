import { WorkflowJournalDomainService } from "@repo/core/modules/session/domain/services/workflow-journal/workflow-journal.domain-service";
import type { WorkflowJournalLine } from "@repo/core/modules/session/domain/services/workflow-journal/workflow-journal.types";
import { describe, expect, it } from "vitest";

const journal = new WorkflowJournalDomainService();

function started(
  agentId: string,
  { label, phase }: { label: string; phase: string },
): WorkflowJournalLine {
  return { type: "started", agentId, label, phase };
}

function result(agentId: string): WorkflowJournalLine {
  return { type: "result", agentId };
}

const RUNNING = { stepRunning: true };
const ENDED = { stepRunning: false };

describe("WorkflowJournalDomainService", () => {
  it("has no phase when the journal has no line", () => {
    expect(journal.phasesOf([], RUNNING)).toEqual([]);
  });

  it("lists the phases in the order they first appear, each with its agents", () => {
    const lines = [
      started("a1", { label: "auth", phase: "Explore" }),
      started("a2", { label: "billing", phase: "Explore" }),
      result("a1"),
      result("a2"),
      started("a3", { label: "rate-limit", phase: "Implement" }),
      started("a4", { label: "headers", phase: "Explore" }),
    ];

    expect(journal.phasesOf(lines, RUNNING)).toEqual([
      {
        index: 0,
        title: "Explore",
        status: "running",
        agents: [
          { label: "auth", status: "done" },
          { label: "billing", status: "done" },
          { label: "headers", status: "running" },
        ],
      },
      {
        index: 1,
        title: "Implement",
        status: "running",
        agents: [{ label: "rate-limit", status: "running" }],
      },
    ]);
  });

  it("marks a phase done once every agent of it gave its result", () => {
    const lines = [
      started("a1", { label: "auth", phase: "Explore" }),
      result("a1"),
      started("a2", { label: "tests", phase: "Verify" }),
    ];

    expect(
      journal.phasesOf(lines, RUNNING).map(({ title, status }) => ({
        title,
        status,
      })),
    ).toEqual([
      { title: "Explore", status: "done" },
      { title: "Verify", status: "running" },
    ]);
  });

  it("stops the agents without a result once the step no longer runs, and their phase with them", () => {
    const lines = [
      started("a1", { label: "auth", phase: "Explore" }),
      result("a1"),
      started("a2", { label: "tests", phase: "Verify" }),
      started("a3", { label: "lint", phase: "Verify" }),
      result("a3"),
    ];

    expect(journal.phasesOf(lines, ENDED)).toEqual([
      {
        index: 0,
        title: "Explore",
        status: "done",
        agents: [{ label: "auth", status: "done" }],
      },
      {
        index: 1,
        title: "Verify",
        status: "stopped",
        agents: [
          { label: "tests", status: "stopped" },
          { label: "lint", status: "done" },
        ],
      },
    ]);
  });

  it("ignores the result of an agent the journal never started", () => {
    const lines = [
      result("ghost"),
      started("a1", { label: "auth", phase: "Explore" }),
    ];

    expect(journal.phasesOf(lines, RUNNING)).toEqual([
      {
        index: 0,
        title: "Explore",
        status: "running",
        agents: [{ label: "auth", status: "running" }],
      },
    ]);
  });
});
