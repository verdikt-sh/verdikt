import { ToolSinceVO } from "@repo/core/modules/tool/domain/tool-since/tool-since.vo";
import { describe, expect, it } from "vitest";

const NOW = new Date(2026, 11, 27, 10, 30);

describe("ToolSinceVO", () => {
  it.each([
    { text: "7d", start: new Date(2026, 11, 20, 10, 30) },
    { text: "36h", start: new Date(2026, 11, 25, 22, 30) },
    { text: "2w", start: new Date(2026, 11, 13, 10, 30) },
    { text: "2026-12-20", start: new Date(2026, 11, 20) },
    { text: "2024-02-29", start: new Date(2024, 1, 29) },
  ])("reads $text as a date", ({ text, start }) => {
    expect(new ToolSinceVO({ text }).startAt(NOW)).toEqual(start);
  });

  it.each([
    "",
    "0d",
    "7",
    "-7d",
    "7D",
    "1000d",
    "7d; rm",
    "last week",
    "2026-02-30",
    "2026-13-01",
    "2026-12-28",
    "2026-12-20T10:00",
  ])("refuses %j", (text) => {
    expect(new ToolSinceVO({ text }).startAt(NOW)).toBeNull();
  });
});
