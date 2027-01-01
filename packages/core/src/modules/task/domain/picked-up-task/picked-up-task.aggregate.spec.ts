import {
  PickedUpTaskAggregate,
  type PickedUpTaskProps,
} from "@repo/core/modules/task/domain/picked-up-task/picked-up-task.aggregate";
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
    taskFolder: "ship-the-sync",
    memberTaskState: "on",
    at: AT,
  });
}

const LATER = new Date("2026-11-21T10:00:00.000Z");

function stored(props: Partial<PickedUpTaskProps>): PickedUpTaskAggregate {
  return new PickedUpTaskAggregate({
    id: "0193f5a0-7c1e-7a00-8000-000000000001",
    props: {
      orgId: "org-1",
      memberId: "member-grace",
      memberName: "Grace",
      title: "Fix the login",
      repoName: "platform",
      taskFolder: null,
      memberTaskState: "on",
      putDownAt: null,
      state: "on",
      ...props,
    },
    createdAt: AT,
    updatedAt: AT,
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

  it("keeps the task folder of its member, picked up and not put down", () => {
    const task = pickedUp();

    expect(task.taskFolder).toBe("ship-the-sync");
    expect(task.isPutDown()).toBe(false);
    expect(task.putDownAt).toBeNull();
  });

  it("follows the task folder the member's documents name, and says when it changed", () => {
    const task = pickedUp();

    expect(task.followFolder(null)).toBe(false);
    expect(task.followFolder("ship-the-sync")).toBe(false);
    expect(task.followFolder("ship-the-sync-2")).toBe(true);
    expect(task.taskFolder).toBe("ship-the-sync-2");
  });

  it("is put down once, and says so", () => {
    const task = pickedUp();

    expect(task.putDown(LATER)).toBe(true);
    expect(task.putDown(new Date("2026-11-22T10:00:00.000Z"))).toBe(false);
    expect(task.isPutDown()).toBe(true);
    expect(task.putDownAt).toEqual(LATER);
  });

  it("is picked up again only once put down, with the member task as it is now", () => {
    const task = pickedUp();

    expect(
      task.pickUpAgain({
        title: "Ship the sync, take two",
        memberName: "Grace H.",
        taskFolder: null,
        memberTaskState: "off",
        at: LATER,
      }),
    ).toBe(false);
    task.putDown(LATER);

    expect(
      task.pickUpAgain({
        title: "Ship the sync, take two",
        memberName: "Grace H.",
        taskFolder: null,
        memberTaskState: "off",
        at: LATER,
      }),
    ).toBe(true);
    expect({
      title: task.title,
      memberName: task.memberName,
      taskFolder: task.taskFolder,
      memberTaskState: task.memberTaskState,
      putDownAt: task.putDownAt,
    }).toEqual({
      title: "Ship the sync, take two",
      memberName: "Grace H.",
      taskFolder: "ship-the-sync",
      memberTaskState: "off",
      putDownAt: null,
    });
  });

  it("follows the title the member gives their task, and says when it changed", () => {
    const task = pickedUp();

    expect(task.retitle("Fix the login")).toBe(false);
    expect(task.retitle("Fix the sign-in")).toBe(true);
    expect(task.title).toBe("Fix the sign-in");
  });

  it("follows the state its member gives their task, and says when it changed", () => {
    const task = pickedUp();

    expect(task.followMemberTask("on", LATER)).toBe(false);
    expect(task.followMemberTask("off", LATER)).toBe(true);
    expect(task.memberTaskState).toBe("off");
    expect(task.hasEnded()).toBe(false);
  });

  it("has ended once its member archived or removed the task, and comes back if they restore it", () => {
    const task = pickedUp();

    task.followMemberTask("archived", LATER);
    expect(task.hasEnded()).toBe(true);
    task.followMemberTask("gone", LATER);
    expect(task.hasEnded()).toBe(true);
    task.followMemberTask("on", LATER);
    expect(task.hasEnded()).toBe(false);
  });

  it("is picked up turned on", () => {
    const task = pickedUp();

    expect(task.state).toBe("on");
    expect(task.storedState).toBe("on");
  });

  it("reads off while put down or ended, whatever state it stored", () => {
    expect(stored({}).state).toBe("on");
    expect(stored({ putDownAt: LATER }).state).toBe("off");
    expect(stored({ memberTaskState: "archived" }).state).toBe("off");
    expect(stored({ memberTaskState: "gone" }).state).toBe("off");
    expect(stored({ memberTaskState: "gone" }).storedState).toBe("on");
  });

  it("stays off once its member restores a task it stored off", () => {
    const task = stored({ memberTaskState: "archived", state: "off" });

    task.followMemberTask("on", LATER);

    expect(task.state).toBe("off");
  });

  it("turns off and on again, and says when the turn changed nothing", () => {
    const task = pickedUp();

    expect(task.turn("on", LATER)).toBe(false);
    expect(task.turn("off", LATER)).toBe(true);
    expect(task.state).toBe("off");
    expect(task.turn("off", LATER)).toBe(false);
    expect(task.turn("on", LATER)).toBe(true);
    expect(task.state).toBe("on");
  });

  it("refuses a turn once put down", () => {
    const task = pickedUp();
    task.putDown(LATER);

    expect(task.turn("on", LATER)).toBe(false);
    expect(task.state).toBe("off");
  });

  it("refuses a turn once its member task has ended", () => {
    const task = pickedUp();
    task.followMemberTask("archived", LATER);

    expect(task.turn("on", LATER)).toBe(false);
    expect(task.state).toBe("off");
  });
  it("turns off once put down, and on again once picked up again", () => {
    const task = pickedUp();

    task.putDown(LATER);
    expect(task.state).toBe("off");

    task.pickUpAgain({
      title: "Fix the login",
      memberName: "Grace",
      taskFolder: null,
      memberTaskState: "on",
      at: LATER,
    });
    expect(task.state).toBe("on");
  });

  it("turns off once its member task ends, and stays off if they restore it", () => {
    for (const ending of ["archived", "gone"] as const) {
      const task = pickedUp();

      task.followMemberTask(ending, LATER);
      expect(task.state).toBe("off");

      task.followMemberTask("on", LATER);
      expect(task.state).toBe("off");
    }
  });

  it("keeps its own state when its member turns their task off or on", () => {
    const task = pickedUp();

    task.followMemberTask("off", LATER);
    expect(task.state).toBe("on");
    task.turn("off", LATER);
    task.followMemberTask("on", LATER);
    expect(task.state).toBe("off");
  });
});
