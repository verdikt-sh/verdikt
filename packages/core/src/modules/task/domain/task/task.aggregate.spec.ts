import { TaskAggregate } from "@repo/core/modules/task/domain/task/task.aggregate";
import { TaskNotPersonalException } from "@repo/core/modules/task/domain/task/task.exceptions";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-11-14T10:00:00.000Z");
const LATER = new Date("2026-11-14T10:01:00.000Z");

function create(prompt: string): TaskAggregate {
  return TaskAggregate.create({
    id: "0190a3c2-7b1e-7c00-8000-000000000001",
    prompt,
    repoName: "platform",
    repoRemote: null,
    position: -1,
    ownership: { orgId: "org", owner: "me" },
    at: AT,
  });
}

describe("TaskAggregate", () => {
  it("is titled by the first line of its prompt that is not blank, shared with the organisation, with no branch yet", () => {
    const task = create("\n   \n  Fix the login  \nIt fails on Safari.");

    expect(task.title).toBe("Fix the login");
    expect(task.visibility).toBe("organization");
    expect(task.branch).toBeNull();
    expect(task.position).toBe(-1);
  });

  it("cuts a long title after its last whole word", () => {
    const words = "tell the reviewer about every risk, ".repeat(5);

    const { title } = create(words);

    expect(title.length).toBeLessThanOrEqual(120);
    expect(title).toBe(
      "tell the reviewer about every risk, tell the reviewer about every risk, tell the reviewer about every risk, tell the…",
    );
  });

  it("cuts one endless word at 120 characters", () => {
    expect(create("é".repeat(130)).title).toBe(`${"é".repeat(119)}…`);
  });

  it("takes a branch once its worktree is ready, and a new place", () => {
    const task = create("Fix");

    task.onBranch("ada/fix", LATER);
    task.moveTo(4.5, LATER);

    expect(task.branch).toBe("ada/fix");
    expect(task.position).toBe(4.5);
    expect(task.updatedAt).toEqual(LATER);
  });

  it("is renamed to the first line of the new title that is not blank, cut at 120 characters", () => {
    const task = create("Fix");

    task.rename("\n  Fix the login on Safari  \nand Firefox", LATER);
    expect(task.title).toBe("Fix the login on Safari");
    expect(task.updatedAt).toEqual(LATER);

    task.rename("é".repeat(130), LATER);
    expect(task.title).toBe(`${"é".repeat(119)}…`);
  });

  it("keeps its title and its date when the new title is blank or the same", () => {
    const task = create("Fix the login");

    task.rename("   \n  ", LATER);
    task.rename("Fix the login  ", LATER);

    expect(task.title).toBe("Fix the login");
    expect(task.updatedAt).toEqual(AT);
  });

  it("changes nothing when the branch, the place or the deletion is already so", () => {
    const task = create("Fix");

    task.moveTo(-1, LATER);
    expect(task.updatedAt).toEqual(AT);
    task.onBranch("ada/fix", LATER);
    task.onBranch("ada/fix", new Date("2026-11-14T11:00:00.000Z"));
    task.delete(LATER);
    task.delete(new Date("2026-11-14T11:00:00.000Z"));

    expect(task.updatedAt).toEqual(LATER);
    expect(task.deletedAt).toEqual(LATER);
  });

  it("is on when it is created, and turns off then on again, touched each time", () => {
    const task = create("Fix");
    expect(task.state).toBe("on");

    task.turn("off", LATER);
    expect(task.state).toBe("off");
    expect(task.updatedAt).toEqual(LATER);

    const evenLater = new Date("2026-11-14T10:02:00.000Z");
    task.turn("on", evenLater);
    expect(task.state).toBe("on");
    expect(task.updatedAt).toEqual(evenLater);
  });

  it("changes nothing when it is turned to the state it is in", () => {
    const task = create("Fix");

    task.turn("on", LATER);

    expect(task.state).toBe("on");
    expect(task.updatedAt).toEqual(AT);
  });

  it("says whether turning it changed its state", () => {
    const task = create("Fix");

    expect(task.turn("on", LATER)).toBe(false);
    expect(task.turn("off", LATER)).toBe(true);
    expect(task.turn("off", LATER)).toBe(false);
  });

  it("replaces a state this version does not know when it is turned on, touched", () => {
    const task = unknownState();

    expect(task.turn("on", LATER)).toBe(true);
    expect(task.state).toBe("on");
    expect(task.storedState).toBe("on");
    expect(task.updatedAt).toEqual(LATER);
  });

  it("reads a state this version does not know as on, and keeps it until it is turned", () => {
    const task = unknownState();

    expect(task.state).toBe("on");
    task.rename("Fix the login", LATER);
    expect(task.storedState).toBe("paused");

    task.turn("off", LATER);
    expect(task.state).toBe("off");
    expect(task.storedState).toBe("off");
  });
});

describe("TaskAggregate.pin", () => {
  it("is not pinned when it is made, and is pinned or unpinned at a date, in its place", () => {
    const task = create("Fix");
    expect(task.pinned).toBe(false);

    expect(task.pin(LATER)).toBe(true);
    expect(task.pinned).toBe(true);
    expect(task.updatedAt).toEqual(LATER);
    expect(task.position).toBe(-1);

    const later = new Date("2026-11-14T10:02:00.000Z");
    expect(task.unpin(later)).toBe(true);
    expect(task.pinned).toBe(false);
    expect(task.updatedAt).toEqual(later);
  });

  it("changes nothing when it is pinned or unpinned already", () => {
    const task = create("Fix");

    expect(task.unpin(LATER)).toBe(false);
    expect(task.updatedAt).toEqual(AT);

    task.pin(LATER);
    const later = new Date("2026-11-14T10:02:00.000Z");
    expect(task.pin(later)).toBe(false);
    expect(task.pinned).toBe(true);
    expect(task.updatedAt).toEqual(LATER);
  });
});

function unknownState(): TaskAggregate {
  return new TaskAggregate({
    id: "0190a3c2-7b1e-7c00-8000-000000000001",
    props: {
      orgId: "org",
      owner: "me",
      visibility: "organization",
      title: "Fix",
      repoName: "platform",
      repoRemote: null,
      branch: null,
      position: 0,
      deletedAt: null,
      state: "paused",
      pinned: false,
      archivedAt: null,
      archivedDocuments: null,
    },
    createdAt: AT,
    updatedAt: AT,
  });
}

describe("TaskAggregate.retitle", () => {
  it("takes the short title of its session while its title is still the one the session had", () => {
    const task = create("Fix the login page, which crashes on Safari");

    expect(
      task.retitle(
        {
          from: "Fix the login page, which crashes on Safari",
          to: "Login crash on Safari",
        },
        LATER,
      ),
    ).toBe(true);
    expect(task.title).toBe("Login crash on Safari");
    expect(task.updatedAt).toEqual(LATER);
  });

  it("keeps a title that is not the one the session had, or a short title that is blank or the same", () => {
    const task = create("Fix the login");
    task.rename("My own name", LATER);
    const renamedAt = task.updatedAt;

    expect(task.retitle({ from: "Fix the login", to: "Login fix" }, AT)).toBe(
      false,
    );
    expect(task.retitle({ from: "My own name", to: "  " }, AT)).toBe(false);
    expect(task.retitle({ from: "My own name", to: "My own name" }, AT)).toBe(
      false,
    );
    expect(task.title).toBe("My own name");
    expect(task.updatedAt).toEqual(renamedAt);
  });
});

describe("TaskAggregate.archive", () => {
  it("is not archived when it is made", () => {
    const task = create("Fix");

    expect(task.isArchived()).toBe(false);
    expect(task.archivedAt).toBeNull();
    expect(task.archivedDocuments).toBeNull();
  });

  it("is archived at a date with its count of documents, stored as archived and read as off", () => {
    const task = create("Fix");

    expect(task.archive({ documents: 4 }, LATER)).toBe(true);

    expect(task.isArchived()).toBe(true);
    expect(task.archivedAt).toEqual(LATER);
    expect(task.archivedDocuments).toBe(4);
    expect(task.storedState).toBe("archived");
    expect(task.state).toBe("off");
    expect(task.updatedAt).toEqual(LATER);
  });

  it("changes nothing when it is archived already", () => {
    const task = create("Fix");
    task.archive({ documents: null }, LATER);
    const later = new Date("2026-11-14T10:02:00.000Z");

    expect(task.archive({ documents: 2 }, later)).toBe(false);
    expect(task.archivedAt).toEqual(LATER);
    expect(task.archivedDocuments).toBeNull();
    expect(task.updatedAt).toEqual(LATER);
  });

  it("cannot be turned while it is archived", () => {
    const task = create("Fix");
    task.archive({ documents: null }, LATER);
    const later = new Date("2026-11-14T10:02:00.000Z");

    expect(task.turn("on", later)).toBe(false);
    expect(task.turn("off", later)).toBe(false);
    expect(task.storedState).toBe("archived");
    expect(task.updatedAt).toEqual(LATER);
  });

  it("is restored off, without its date and count", () => {
    const task = create("Fix");
    task.archive({ documents: 3 }, LATER);
    const later = new Date("2026-11-14T10:02:00.000Z");

    expect(task.restore(later)).toBe(true);

    expect(task.isArchived()).toBe(false);
    expect(task.archivedAt).toBeNull();
    expect(task.archivedDocuments).toBeNull();
    expect(task.storedState).toBe("off");
    expect(task.updatedAt).toEqual(later);
    expect(task.turn("on", later)).toBe(true);
  });

  it("changes nothing when it is restored and was not archived", () => {
    const task = create("Fix");

    expect(task.restore(LATER)).toBe(false);
    expect(task.storedState).toBe("on");
    expect(task.updatedAt).toEqual(AT);
  });

  it("is shown in its organisation while it is attached, and in Personal once it is not", () => {
    expect(TaskAggregate.spaceOf("northwind", new Set(["northwind"]))).toBe(
      "northwind",
    );
    expect(TaskAggregate.spaceOf("northwind", new Set(["contoso"]))).toBeNull();
    expect(create("Fix").isPersonal(new Set(["contoso"]))).toBe(true);
    expect(create("Fix").isPersonal(new Set(["org"]))).toBe(false);
  });

  it("moves to an organisation while it is Personal, keeping its id", () => {
    const task = create("Fix");
    const to = { orgId: "northwind", owner: "ada" };

    task.moveToOrganisation({
      to,
      attached: new Set(["northwind"]),
      at: LATER,
    });

    expect({ id: task.id, orgId: task.orgId, owner: task.owner }).toEqual({
      id: "0190a3c2-7b1e-7c00-8000-000000000001",
      ...to,
    });
    expect(task.updatedAt).toEqual(LATER);
  });

  it("refuses to move once it belongs to an organisation", () => {
    const task = create("Fix");

    expect(() =>
      task.moveToOrganisation({
        to: { orgId: "contoso", owner: "ada" },
        attached: new Set(["org", "contoso"]),
        at: LATER,
      }),
    ).toThrow(TaskNotPersonalException);
    expect(task.orgId).toBe("org");
  });
});
