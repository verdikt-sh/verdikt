import { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type {
  AutomationAgent,
  AutomationCopy,
  AutomationDraft,
  ToolStart,
} from "@repo/core/modules/automation/domain/automation/automation.types";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-12-25T07:00:00.000Z");
const LATER = new Date("2026-12-25T09:00:00.000Z");
const DRAFT: AutomationDraft = {
  name: " Client report ",
  flow: { level: "project", name: "report" },
  repo: { id: "repo", name: "platform", remote: null },
  launchText: null,
  agent: null,
  inputs: { values: { client: "acme" }, secrets: [] },
  starts: { kind: "schedule", cron: " 0  8 * * * " },
};

function automation(): AutomationAggregate {
  return AutomationAggregate.create({
    id: "automation",
    owner: { orgId: "org", owner: "me" },
    draft: DRAFT,
    at: AT,
  });
}

function copyOf(changes: Partial<AutomationCopy> = {}): AutomationCopy {
  const { createdAt, updatedAt, name, flow, repo, launchText, inputs, starts } =
    automation();
  return {
    id: "automation",
    orgId: "org",
    owner: "me",
    createdAt,
    updatedAt,
    deletedAt: null,
    name,
    flow,
    repo: { name: repo.name, remote: repo.remote },
    launchText,
    inputs,
    agent: null,
    starts,
    enabled: true,
    deviceId: null,
    takeOvers: 0,
    ...changes,
  };
}

const CODEX: AutomationAgent = {
  id: "codex",
  model: "gpt-5",
  effort: "high",
  permissionMode: "ask",
  fastMode: false,
};

const TOOL: ToolStart = {
  kind: "tool",
  tool: { level: "personal", name: "ready-tickets" },
  values: { team: "platform", state: "ready" },
  whose: { kind: "mine" },
  fills: { inputs: { ticket: "id" }, launchText: null },
  everyMinutes: 1,
};

function onTool(changes: Partial<ToolStart> = {}): AutomationAggregate {
  return AutomationAggregate.create({
    id: "automation",
    owner: { orgId: "org", owner: "me" },
    draft: { ...DRAFT, starts: { ...TOOL, ...changes } },
    at: AT,
  });
}

function off(automated: AutomationAggregate): AutomationAggregate {
  automated.turn(false, LATER);
  return automated;
}

function removed(automated: AutomationAggregate): AutomationAggregate {
  automated.remove(LATER);
  return automated;
}

function takenOver(): AutomationAggregate {
  return AutomationAggregate.receive(
    copyOf({ starts: TOOL, deviceId: "laptop" }),
    { repoId: null, at: AT },
  );
}

describe("AutomationAggregate", () => {
  it("keeps its agent when a copy names none, and takes the one a copy names", () => {
    const mine = AutomationAggregate.receive(copyOf({ agent: CODEX }), {
      repoId: null,
      at: AT,
    });

    expect(mine.isSameAs(copyOf())).toBe(true);
    mine.received(copyOf({ name: "Weekly" }), { repoId: null, at: AT });
    expect(mine).toMatchObject({ name: "Weekly", agent: CODEX });

    const claude = { ...CODEX, id: "claude", model: "opus" };
    expect(mine.isSameAs(copyOf({ name: "Weekly", agent: claude }))).toBe(
      false,
    );
    mine.received(copyOf({ agent: claude }), { repoId: null, at: AT });
    expect(mine.agent).toEqual(claude);
  });

  it("starts on, with a tidy name and schedule, and nothing of the past to run", () => {
    expect(automation()).toMatchObject({
      name: "Client report",
      starts: { kind: "schedule", cron: "0 8 * * *" },
      enabled: true,
      checkedUntil: AT,
      pause: null,
    });
  });

  it("forgets the times before a new schedule, and keeps them for any other change", () => {
    const changed = automation();
    changed.change({ ...DRAFT, name: "Weekly" }, LATER);
    expect(changed.checkedUntil).toEqual(AT);

    changed.change(
      { ...DRAFT, starts: { kind: "schedule", cron: "0 9 * * *" } },
      LATER,
    );
    expect(changed.checkedUntil).toEqual(LATER);
  });

  it("follows no schedule once a tool starts it, and forgets the times before when that changes", () => {
    const changed = automation();
    changed.change({ ...DRAFT, starts: TOOL }, AT);
    expect(changed).toMatchObject({ starts: TOOL, cron: null });

    const { state, team } = { state: "ready", team: "platform" };
    changed.change(
      { ...DRAFT, starts: { ...TOOL, values: { state, team } } },
      LATER,
    );
    expect(changed.checkedUntil).toEqual(AT);

    changed.change(
      { ...DRAFT, starts: { ...TOOL, whose: { kind: "everyone" } } },
      LATER,
    );
    expect(changed.checkedUntil).toEqual(LATER);
  });

  it("keeps the tool that starts it when a copy names a cron alone, and loses it to a schedule", () => {
    const mine = automation();
    mine.change({ ...DRAFT, starts: TOOL }, AT);
    const starts = { kind: "cron-alone", cron: "0 8 * * *" } as const;
    expect(mine.isSameAs(copyOf({ starts }))).toBe(true);
    expect(mine.isSameAs(copyOf())).toBe(false);

    mine.received(copyOf({ name: "Weekly", starts }), {
      repoId: "repo",
      at: LATER,
    });
    expect(mine).toMatchObject({
      name: "Weekly",
      starts: TOOL,
      checkedUntil: AT,
    });

    mine.received(copyOf(), { repoId: "repo", at: LATER });
    expect(mine).toMatchObject({
      starts: { kind: "schedule", cron: "0 8 * * *" },
      checkedUntil: LATER,
    });
  });

  it("forgets the times it was off for once turned on again", () => {
    const turned = automation();
    expect(turned.turn(true, LATER)).toBe(false);
    turned.turn(false, AT);
    turned.turn(true, LATER);

    expect(turned.checkedUntil).toEqual(LATER);
  });

  it("tells whether a pause changed anything, and drops it once the user changes the automation", () => {
    const paused = automation();
    const pause = {
      reason: "repo-missing",
      inputs: [],
      problem: null,
    } as const;
    expect(paused.paused(pause, AT)).toBe(true);
    expect(paused.paused({ ...pause }, AT)).toBe(false);
    expect(paused.updatedAt).toEqual(AT);

    paused.change(DRAFT, LATER);
    expect(paused.pause).toBeNull();
  });

  it("forgets the times it was paused for, however the pause ends", () => {
    const pause = {
      reason: "repo-missing",
      inputs: [],
      problem: null,
    } as const;
    const rechecked = automation();
    rechecked.paused(pause, AT);
    expect(rechecked.checkedUntil).toEqual(AT);
    rechecked.paused(null, LATER);
    expect(rechecked.checkedUntil).toEqual(LATER);

    const changed = automation();
    changed.paused(pause, AT);
    changed.change(DRAFT, LATER);
    expect(changed.checkedUntil).toEqual(LATER);
  });

  it("keeps the name alone of an answer that is now secret", () => {
    const hidden = automation();
    hidden.hidden(["client"], LATER);

    expect(hidden.inputs).toEqual({ values: {}, secrets: ["client"] });
    expect(hidden.updatedAt).toEqual(LATER);
  });

  it("takes over an automation another installation runs, on and with nothing of the past to run", () => {
    const elsewhere = AutomationAggregate.receive(
      copyOf({ deviceId: "laptop" }),
      { repoId: "repo", at: AT },
    );
    expect(elsewhere.runsHere).toBe(false);
    expect(elsewhere.turn(false, LATER)).toBe(false);

    expect(elsewhere.turn(true, LATER)).toBe(true);
    expect(elsewhere).toMatchObject({
      runsHere: true,
      takeOvers: 1,
      enabled: true,
      checkedUntil: LATER,
      updatedAt: LATER,
    });
  });

  it("stops running here once a copy says another installation runs it, and forgets why it was paused", () => {
    const mine = automation();
    mine.paused({ reason: "repo-missing", inputs: [], problem: null }, AT);
    const copy = copyOf({ deviceId: "desktop", updatedAt: LATER });
    expect(mine.isSameAs(copy)).toBe(false);

    mine.received(copy, { repoId: "repo", at: LATER });

    expect(mine).toMatchObject({ runsHere: false, pause: null });
    expect(mine.isSameAs(copy)).toBe(true);
  });

  it("keeps the times it already checked when a copy changes something else than its schedule", () => {
    const mine = automation();
    mine.received(copyOf({ name: "Weekly" }), { repoId: "repo", at: LATER });
    expect(mine).toMatchObject({ name: "Weekly", checkedUntil: AT });

    mine.received(copyOf({ starts: { kind: "schedule", cron: "0 9 * * *" } }), {
      repoId: "repo",
      at: LATER,
    });
    expect(mine.checkedUntil).toEqual(LATER);
  });

  it("leaves its organisation as it runs here, and off when it ran elsewhere", () => {
    const personal = { orgId: "personal", owner: "device" };
    const mine = automation();
    mine.leave(personal, LATER);
    expect(mine).toMatchObject({ ...personal, enabled: true });

    const elsewhere = AutomationAggregate.receive(
      copyOf({ deviceId: "laptop" }),
      { repoId: null, at: AT },
    );
    elsewhere.leave(personal, LATER);
    expect(elsewhere).toMatchObject({
      ...personal,
      runsHere: true,
      enabled: false,
    });
  });

  describe("a tool of its repo, when the repo changes", () => {
    const OF_REPO = {
      tool: { level: "project", name: "ready-tickets" },
    } as const;

    function inRepo(
      repo: { id: string | null; remote: string | null },
      starts: Partial<ToolStart> = OF_REPO,
    ) {
      return AutomationAggregate.create({
        id: "automation",
        owner: { orgId: "org", owner: "me" },
        draft: {
          ...DRAFT,
          starts: { ...TOOL, ...starts },
          repo: { name: "platform", ...repo },
        },
        at: AT,
      });
    }

    it("is another tool in another repo, whose events are new", () => {
      const before = inRepo({ id: "r1", remote: "github.com/a/one" });
      const after = inRepo({ id: "r2", remote: "github.com/a/two" });

      expect(after.readingAfter(before)).toBe("starts-again");
      expect(after.forgetsEventsOf(before)).toBe(true);
      expect(after.triggerTool).toEqual({
        level: "project",
        repoId: "r2",
        name: "ready-tickets",
      });
    });

    it("stays the same tool once the same repo is connected again", () => {
      const before = inRepo({ id: "r1", remote: "github.com/a/one" });
      const after = inRepo({ id: "r2", remote: "github.com/a/one" });

      expect(after.readingAfter(before)).toBe("goes-on");
      expect(after.forgetsEventsOf(before)).toBe(false);
    });

    it("is another tool in another repo, neither of them connected here", () => {
      const before = inRepo({ id: null, remote: "github.com/a/one" });
      const after = inRepo({ id: null, remote: "github.com/a/two" });

      expect(after.readingAfter(before)).toBe("starts-again");
      expect(after.forgetsEventsOf(before)).toBe(true);
    });

    it("changes nothing for a personal tool", () => {
      const before = inRepo({ id: "r1", remote: null }, {});
      const after = inRepo({ id: "r2", remote: null }, {});

      expect(after.readingAfter(before)).toBe("goes-on");
      expect(after.forgetsEventsOf(before)).toBe(false);
      expect(after.triggerTool?.repoId).toBeNull();
    });
  });

  describe("what a change does to the reading of its trigger", () => {
    it.each([
      {
        what: "with other people",
        before: onTool(),
        after: onTool({ whose: { kind: "everyone" } }),
      },
      {
        what: "at another rhythm",
        before: onTool(),
        after: onTool({ everyMinutes: 5 }),
      },
      {
        what: "with the same values in another order",
        before: onTool(),
        after: onTool({ values: { state: "ready", team: "platform" } }),
      },
      {
        what: "while it stays off",
        before: off(onTool()),
        after: off(onTool({ values: {} })),
      },
      { what: "with a schedule", before: automation(), after: automation() },
    ])("goes on $what", ({ before, after }) => {
      expect(after.readingAfter(before)).toBe("goes-on");
    });

    it.each([
      {
        what: "with another tool",
        before: onTool(),
        after: onTool({ tool: { level: "personal", name: "other" } }),
      },
      {
        what: "with other values",
        before: onTool(),
        after: onTool({ values: { team: "web" } }),
      },
      { what: "once turned on", before: off(onTool()), after: onTool() },
      { what: "once taken over", before: takenOver(), after: onTool() },
      { what: "instead of a schedule", before: automation(), after: onTool() },
      { what: "when it is new", before: null, after: onTool() },
    ])("starts again $what", ({ before, after }) => {
      expect(after.readingAfter(before)).toBe("starts-again");
    });

    it.each([
      ["turned off", off(onTool())],
      ["deleted", removed(onTool())],
      ["taken over elsewhere", takenOver()],
      ["put on a schedule", automation()],
    ])("ends once %s", (_, after) => {
      expect(after.readingAfter(onTool())).toBe("ends");
    });
  });
});
