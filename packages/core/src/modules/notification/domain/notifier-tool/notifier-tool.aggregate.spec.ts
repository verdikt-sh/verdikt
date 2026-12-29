import {
  NOTIFICATION_EVENT_NAMES,
  NOTIFICATION_EVENTS,
} from "@repo/core/modules/notification/domain/notification-event/notification-event.catalog";
import { NotifierToolAggregate } from "@repo/core/modules/notification/domain/notifier-tool/notifier-tool.aggregate";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-01-01T00:00:00.000Z");
const LATER = new Date("2026-01-02T00:00:00.000Z");

function added(): NotifierToolAggregate {
  return NotifierToolAggregate.add({ name: "phone/notify", at: AT });
}

describe("a notifier tool", () => {
  it("starts by sending when the user is away, with replies off", () => {
    const tool = added();

    expect(tool.settings).toEqual({
      sends: "away",
      answers: true,
      replies: false,
      mutedRepos: [],
    });
    expect(tool.events()).toEqual(
      NOTIFICATION_EVENT_NAMES.filter(
        (event) => NOTIFICATION_EVENTS[event].toTools,
      ),
    );
  });

  it("keeps only the choices that differ from the usual ones", () => {
    const tool = added();

    tool.choose({ event: "comment", isOn: true, at: LATER });
    tool.choose({ event: "step-ask", isOn: false, at: LATER });
    expect(tool.eventChanges).toEqual({ comment: true, "step-ask": false });
    expect(tool.wants("comment")).toBe(true);
    expect(tool.wants("step-ask")).toBe(false);

    tool.choose({ event: "comment", isOn: false, at: LATER });
    expect(tool.eventChanges).toEqual({ "step-ask": false });
    expect(tool.updatedAt).toEqual(LATER);
  });

  it("changes only the settings given", () => {
    const tool = added();

    tool.change({ replies: true, answers: null }, LATER);

    expect(tool.settings).toEqual({
      sends: "away",
      answers: true,
      replies: true,
      mutedRepos: [],
    });
  });

  it("never mutes what needs the user", () => {
    const tool = added();
    expect(tool.hears("flow-failed", "a-repo")).toBe(true);

    tool.change({ mutedRepos: ["a-repo"] }, LATER);

    expect(tool.hears("flow-failed", "a-repo")).toBe(false);
    expect(tool.hears("flow-failed", "another-repo")).toBe(true);
    expect(tool.hears("flow-failed", null)).toBe(true);
    expect(tool.hears("step-ask", "a-repo")).toBe(true);
  });
});
