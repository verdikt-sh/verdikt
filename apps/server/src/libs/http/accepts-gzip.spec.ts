import { describe, expect, it } from "vitest";

import { acceptsGzip } from "~/libs/http/accepts-gzip";

describe("acceptsGzip", () => {
  it.each([
    "gzip",
    "GZIP",
    "x-gzip",
    "gzip, deflate",
    "br, gzip, deflate",
    "deflate , gzip ; q=0.5",
    "gzip;q=1.000",
    "*",
    "identity;q=0.5, gzip",
    "identity;q=0, *;q=0.1",
    ",, gzip,",
  ])("takes gzip when the client sends %j", (sent) => {
    expect(acceptsGzip(sent)).toBe(true);
  });

  it.each([
    null,
    "",
    "identity",
    "br",
    "deflate, br;q=1",
    "gzip;q=0",
    "gzip;q=0.000, *",
    "*;q=0",
    "identity, gzip;q=0.5",
    "gzip;q=yes",
    "gzip;q=-1",
    "gzip;q=",
    "gzipped",
    ";;;,,,=",
  ])("sends the answer plain when the client sends %j", (sent) => {
    expect(acceptsGzip(sent)).toBe(false);
  });
});
