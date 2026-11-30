import { PickedUpTaskAggregate } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-11-20T10:00:00.000Z");

function pickedUp(): PickedUpTaskAggregate {
  return PickedUpTaskAggregate.pickUp({
    taskId: "0193f5a0-7c1e-7a00-8000-000000000001",
    orgId: "org-1",
    memberId: "member-grace",
    memberName: "Grace",
    title: "Fix the login",
    repoName: "platform",
    at: AT,
  });
}

describe("PickedUpTaskAggregate", () => {
  it("picks up a member task under the id the member gave it", () => {
    const task = pickedUp();

    expect({
      id: task.id,
      taskId: task.taskId,
      orgId: task.orgId,
      memberId: task.memberId,
      memberName: task.memberName,
      title: task.title,
      repoName: task.repoName,
      createdAt: task.createdAt,
    }).toEqual({
      id: "0193f5a0-7c1e-7a00-8000-000000000001",
      taskId: "0193f5a0-7c1e-7a00-8000-000000000001",
      orgId: "org-1",
      memberId: "member-grace",
      memberName: "Grace",
      title: "Fix the login",
      repoName: "platform",
      createdAt: AT,
    });
  });

  it("follows the title the member gives their task, and says when it changed", () => {
    const task = pickedUp();

    expect(task.retitle("Fix the login")).toBe(false);
    expect(task.retitle("Fix the sign-in")).toBe(true);
    expect(task.title).toBe("Fix the sign-in");
  });
});
