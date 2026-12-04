import { describe, expect, it } from "vitest";

import { allChannels, resolveChannel } from "./channel.js";
import { APP_SCHEME } from "./renderer-source.js";

describe("resolveChannel", () => {
  it("is dev whenever the app is not packaged", () => {
    expect(
      resolveChannel({ packaged: false, productName: "Verdikt Beta" }).name,
    ).toBe("dev");
  });

  it("follows the product name written into a packaged app", () => {
    expect(
      resolveChannel({ packaged: true, productName: "Verdikt" }).name,
    ).toBe("stable");
    expect(
      resolveChannel({ packaged: true, productName: "Verdikt Beta" }).name,
    ).toBe("beta");
    expect(
      resolveChannel({ packaged: true, productName: "Verdikt Test" }).name,
    ).toBe("test");
  });

  it("knows the bundle id macOS files a packaged app's notifications under", () => {
    expect(
      resolveChannel({ packaged: true, productName: "Verdikt" }).appId,
    ).toBe("sh.verdikt.desktop");
    expect(
      resolveChannel({ packaged: false, productName: "Verdikt" }).appId,
    ).toBeNull();
  });

  it("refuses a packaged app no channel names", () => {
    expect(() =>
      resolveChannel({ packaged: true, productName: "Other" }),
    ).toThrow('no release channel is named "Other"');
  });
});

describe("the channels", () => {
  it("never share a name or a scheme, nor take the scheme pages load from", () => {
    const channels = allChannels();
    const schemes = channels.map((channel) => channel.scheme);

    expect(new Set(schemes).size).toBe(channels.length);
    expect(new Set(channels.map((channel) => channel.productName)).size).toBe(
      channels.length,
    );
    expect(schemes).not.toContain(APP_SCHEME);
  });
});
