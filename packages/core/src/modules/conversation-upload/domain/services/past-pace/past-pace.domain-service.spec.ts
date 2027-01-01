import { PastPaceDomainService } from "@repo/core/modules/conversation-upload/domain/services/past-pace/past-pace.domain-service";
import { describe, expect, it } from "vitest";

const OPEN = { isClosed: () => false, isInterrupted: () => false };

describe("the pace of what is sent from the past", () => {
  const paces = new PastPaceDomainService();

  it("pauses after four chunks, without being cut", () => {
    const pace = paces.ofPast(OPEN);
    for (let asked = 0; asked < 4; asked += 1) {
      expect(pace.stops()).toBe(false);
      pace.asked();
    }

    expect(pace.stops()).toBe(true);
    expect(pace.isPaused).toBe(true);
    expect(pace.isCut()).toBe(false);
  });

  it("never runs out for what was written today", () => {
    const pace = paces.ofToday(OPEN);
    for (let asked = 0; asked < 50; asked += 1) {
      pace.asked();
    }

    expect(pace.stops()).toBe(false);
  });

  it("is cut, and not paused, once the turn is closed", () => {
    const pace = paces.ofPast({ ...OPEN, isClosed: () => true });

    expect(pace.isCut()).toBe(true);
    expect(pace.isPaused).toBe(false);
  });
});
