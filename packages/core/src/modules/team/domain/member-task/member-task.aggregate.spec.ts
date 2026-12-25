import { MemberDocumentEntity } from "@repo/core/modules/team/domain/member-task/member-document/member-document.entity";
import { MemberTaskAggregate } from "@repo/core/modules/team/domain/member-task/member-task.aggregate";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-11-01T10:00:00Z");

function documentOf(id: string, contentHash = "one"): MemberDocumentEntity {
  return new MemberDocumentEntity({
    id,
    props: {
      orgId: "org",
      owner: "member",
      taskId: "task",
      path: `${id}.md`,
      contentHash,
      size: 3,
    },
    createdAt: AT,
    updatedAt: AT,
  });
}

function taskWith(documents: MemberDocumentEntity[]): MemberTaskAggregate {
  return new MemberTaskAggregate({
    id: "task",
    props: {
      orgId: "org",
      owner: "member",
      title: "Task",
      repoName: "repo",
      repoRemote: null,
      branch: null,
      state: "on",
      archivedAt: null,
      documents,
    },
    createdAt: AT,
    updatedAt: AT,
  });
}

describe("MemberTaskAggregate", () => {
  it("replaces the document it held by the one it receives and keeps the others", () => {
    const task = taskWith([documentOf("spec"), documentOf("plan")]);

    task.receive(documentOf("spec", "two"));

    expect(
      task.documents.map(({ id, contentHash }) => [id, contentHash]),
    ).toEqual([
      ["plan", "one"],
      ["spec", "two"],
    ]);
    expect(task.receivedDocuments.map(({ id }) => id)).toEqual(["spec"]);
  });

  it("removes a document it received, and only that one", () => {
    const task = taskWith([documentOf("plan")]);

    task.receive(documentOf("spec"));
    task.remove("spec");

    expect(task.documents.map(({ id }) => id)).toEqual(["plan"]);
    expect(task.receivedDocuments).toEqual([]);
    expect(task.removedDocuments).toEqual(["spec"]);
  });

  it("no longer removes a document received again", () => {
    const task = taskWith([documentOf("spec")]);

    task.remove("spec");
    task.receive(documentOf("spec"));

    expect(task.documents.map(({ id }) => id)).toEqual(["spec"]);
    expect(task.receivedDocuments.map(({ id }) => id)).toEqual(["spec"]);
    expect(task.removedDocuments).toEqual([]);
  });
});
