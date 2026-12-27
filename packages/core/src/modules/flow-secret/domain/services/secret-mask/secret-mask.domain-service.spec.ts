import { SecretMaskDomainService } from "@repo/core/modules/flow-secret/domain/services/secret-mask/secret-mask.domain-service";
import { describe, expect, it } from "vitest";

const TOKEN = "xoxb-planted/secret+value?&=é";
const OLD = "xoxb-the-old-token-1";
const masks = new SecretMaskDomainService();
const mask = masks.maskOf([
  { name: "SLACK_BOT_TOKEN", value: TOKEN },
  { name: null, value: OLD },
]);

function base64(text: string): string {
  return Buffer.from(text, "utf8").toString("base64");
}

describe("SecretMaskDomainService", () => {
  it("masks a secret with its name, wherever a line holds it", () => {
    expect(mask.text(`token=${TOKEN} then ${TOKEN}`)).toBe(
      "token=•••• SLACK_BOT_TOKEN then •••• SLACK_BOT_TOKEN",
    );
  });

  it("masks the base64, URL-safe base64, URL and JSON forms of a secret", () => {
    const forms = [
      base64(TOKEN),
      base64(TOKEN).replaceAll("+", "-").replaceAll("/", "_"),
      encodeURIComponent(TOKEN),
      JSON.stringify({ token: TOKEN }),
    ];

    for (const form of forms) {
      expect(mask.text(`sent ${form}`)).not.toContain(form);
      expect(mask.text(`sent ${form}`)).toContain("•••• SLACK_BOT_TOKEN");
    }
  });

  it("masks a secret whose letters out of ASCII a script wrote as JSON escapes", () => {
    const both = masks.maskOf([{ name: "KEY", value: 'pässwörd-"🔑"-1' }]);

    expect(
      both.text(String.raw`{"k": "p\u00e4ssw\u00f6rd-\"\ud83d\udd11\"-1"}`),
    ).toBe('{"k": "•••• KEY"}');
    expect(both.text(String.raw`p\u00E4ssw\u00F6rd-\"\uD83D\uDD11\"-1`)).toBe(
      "•••• KEY",
    );
  });

  it("masks a secret base64-encoded inside a longer text, at any byte offset", () => {
    for (const before of ["", "a", "ab", "abc"]) {
      const header = base64(`${before}user:${TOKEN}`);

      expect(mask.text(header)).toContain("•••• SLACK_BOT_TOKEN");
      expect(mask.text(header)).not.toBe(header);
    }
  });

  it("keeps masking a value replaced or deleted, without its name", () => {
    expect(mask.text(`old ${OLD}`)).toBe("old ••••");
  });

  it("masks the longest form first, so no piece of a longer form is left", () => {
    const short = "abcdefgh";
    const both = masks.maskOf([
      { name: "SHORT", value: short },
      { name: "LONG", value: `${short}-and-more` },
    ]);

    expect(both.text(`${short}-and-more ${short}`)).toBe(
      "•••• LONG •••• SHORT",
    );
  });

  it("leaves a text without a secret as it is, and masks nothing with no secret", () => {
    expect(mask.text("nothing to hide")).toBe("nothing to hide");
    expect(masks.maskOf([]).text(TOKEN)).toBe(TOKEN);
  });

  it("masks the bytes of a transcript with as many bytes, so its offsets stay", () => {
    const line = Buffer.from(
      `${JSON.stringify({ text: `use ${TOKEN}` })}\n`,
      "utf8",
    );

    const masked = Buffer.from(mask.bytes(line));

    expect(masked).toHaveLength(line.length);
    expect(masked.toString("utf8")).not.toContain(
      JSON.stringify(TOKEN).slice(1, -1),
    );
    expect(masked.toString("utf8")).toContain("*****");
  });

  it("masks the start of a secret cut at the end of the bytes, as the rest comes in a later upload", () => {
    const cut = Buffer.from(`{"text":"use ${OLD.slice(0, 10)}`, "utf8");

    expect(Buffer.from(mask.bytes(cut)).toString("utf8")).toBe(
      '{"text":"use **********',
    );
  });

  it("cuts a long text only where no secret sits across the cut, and keeps back what could start one", () => {
    const longest = mask.longestForm;
    for (let before = 0; before < 40; before += 1) {
      const whole = `${"x".repeat(longest + before)}${TOKEN}${"y".repeat(10)}`;
      const at = mask.cutAt(whole);

      expect(
        at <= longest + before || at >= longest + before + TOKEN.length,
      ).toBe(true);
    }
    const started = `${"x".repeat(longest * 2)}${TOKEN.slice(0, 6)}`;

    expect(mask.cutAt(started)).toBeLessThanOrEqual(longest * 2);
  });

  it("finds a secret in text and in bytes by the same forms", () => {
    const line = `use ${base64(TOKEN)} and ${encodeURIComponent(OLD)}`;
    const bytes = Buffer.from(mask.bytes(Buffer.from(line, "utf8")));

    expect(mask.text(line)).toBe("use •••• SLACK_BOT_TOKEN and ••••");
    expect(bytes.toString("utf8")).not.toMatch(/[A-Za-z0-9]{6}/u);
  });
});
