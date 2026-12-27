import type { PrintAnswer } from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.types";
import {
  FAKE_CLAUDE_CODE,
  FakeClaudeCodeAdapter,
} from "@repo/core/modules/claude-code/adapters/claude-code/fake-claude-code.adapter";
import { PrintService } from "@repo/core/modules/claude-code/services/print/print.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { beforeEach, describe, expect, it, vi } from "vitest";

const INSTALLATION = { path: FAKE_CLAUDE_CODE.path, version: "2.4.1" };

const REQUEST = {
  model: "haiku",
  system: "Write a title.",
  answerLanguage: "the language of the prompt",
  prompt: "Fix the login page",
  timeoutMs: 30_000,
  queue: "title",
  maxBytes: 4096,
  env: {},
  isolated: false,
  signal: null,
};

describe("PrintService", () => {
  let port: FakeClaudeCodeAdapter;
  let prints: PrintService;

  beforeEach(() => {
    port = new FakeClaudeCodeAdapter([
      FAKE_CLAUDE_CODE,
      { ...FAKE_CLAUDE_CODE, path: "/other/claude" },
    ]);
    prints = new PrintService(
      port,
      new LoggingService(new FakeLoggerAdapter()),
    );
  });

  it("answers the text the installation printed", async () => {
    port.answerPrints({ kind: "answered", text: "Login fix" });

    await expect(prints.run(INSTALLATION, REQUEST)).resolves.toBe("Login fix");
    expect(port.asked).toEqual([REQUEST]);
  });

  it("answers nothing when the print gave nothing", async () => {
    await expect(prints.run(INSTALLATION, REQUEST)).resolves.toBeNull();
  });

  it("runs one print at a time in its queue, the next waiting for its turn", async () => {
    const first = Promise.withResolvers<PrintAnswer>();
    port.answerPrints(first.promise);

    const one = prints.run(INSTALLATION, REQUEST);
    const two = prints.run(
      { path: "/other/claude", version: "2.4.1" },
      { ...REQUEST, prompt: "Second" },
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(port.asked.map((asked) => asked.prompt)).toEqual([
      "Fix the login page",
    ]);
    first.resolve({ kind: "answered", text: "Login fix" });

    await expect(one).resolves.toBe("Login fix");
    await expect(two).resolves.toBe("Login fix");
    expect(port.asked.map((asked) => asked.prompt)).toEqual([
      "Fix the login page",
      "Second",
    ]);
  });

  it("lets a print of another queue run while one is running", async () => {
    port.answerPrints(Promise.withResolvers<PrintAnswer>().promise);
    void prints.run(INSTALLATION, { ...REQUEST, queue: "report" });
    await vi.waitFor(() => {
      expect(port.asked).toHaveLength(1);
    });
    port.answerPrints({ kind: "answered", text: "Login fix" });

    await expect(prints.run(INSTALLATION, REQUEST)).resolves.toBe("Login fix");
  });

  it("asks nothing for a print cancelled while it waited", async () => {
    const first = Promise.withResolvers<PrintAnswer>();
    port.answerPrints(first.promise);
    const caller = new AbortController();
    const one = prints.run(INSTALLATION, REQUEST);
    const two = prints.run(INSTALLATION, {
      ...REQUEST,
      signal: caller.signal,
    });

    caller.abort();
    first.resolve({ kind: "answered", text: "Login fix" });

    await expect(one).resolves.toBe("Login fix");
    await expect(two).resolves.toBeNull();
    expect(port.asked).toHaveLength(1);
  });

  it("still asks for a plain print from a claude that refused an isolated one", async () => {
    port.answerPrints({ kind: "unsupported" });
    await prints.run(INSTALLATION, { ...REQUEST, isolated: true });
    port.answerPrints({ kind: "answered", text: "Login fix" });

    await expect(prints.run(INSTALLATION, REQUEST)).resolves.toBe("Login fix");
    await expect(
      prints.run(INSTALLATION, { ...REQUEST, isolated: true }),
    ).resolves.toBeNull();
  });

  it("asks an installation that refused a flag nothing more, by path and version", async () => {
    port.answerPrints({ kind: "unsupported" });

    await expect(prints.run(INSTALLATION, REQUEST)).resolves.toBeNull();
    await expect(prints.run(INSTALLATION, REQUEST)).resolves.toBeNull();
    expect(port.asked).toHaveLength(1);

    port.answerPrints({ kind: "answered", text: "Login fix" });
    await expect(
      prints.run({ ...INSTALLATION, version: "2.5.0" }, REQUEST),
    ).resolves.toBe("Login fix");
    await expect(
      prints.run({ path: "/other/claude", version: "2.4.1" }, REQUEST),
    ).resolves.toBe("Login fix");
    expect(port.asked).toHaveLength(3);
  });
});
