import { isReachedSafely } from "@repo/core/libs/url/safe-origin";
import { describe, expect, it } from "vitest";

describe("isReachedSafely", () => {
  it.each([
    ["https://mcp.example/mcp", true],
    ["http://localhost:3000", true],
    ["http://127.0.0.1:8080", true],
    ["http://[::1]:8080", true],
    ["http://mcp.example/mcp", false],
    ["ftp://localhost/file", false],
  ])(
    "says whether %s is reached over https or on this device only",
    (url, safe) => {
      expect(isReachedSafely(new URL(url))).toBe(safe);
    },
  );
});
