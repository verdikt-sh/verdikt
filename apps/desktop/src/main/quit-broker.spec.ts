import { EventEmitter } from "node:events";

import {
  QUIT_ANSWER_MESSAGE,
  QUIT_REQUEST_MESSAGE,
} from "@repo/sdk/electron-bridge";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest";

import { QuitBroker } from "./quit-broker.js";

const listen = vi.hoisted(() =>
  vi.fn<
    (
      channel: string,
      handler: (event: unknown, answer: unknown) => void,
    ) => void
  >(),
);

vi.mock("electron", () => ({
  ipcMain: { on: listen },
}));

const ORIGIN = "verdikt-app://app";
const ANSWER_WITHIN_MS = 500;

type FakeContents = EventEmitter & {
  mainFrame: { origin: string };
  send: Mock<(channel: string, subject: string) => void>;
};

function fakeContents(): FakeContents {
  return Object.assign(new EventEmitter(), {
    mainFrame: { origin: ORIGIN },
    send: vi.fn<(channel: string, subject: string) => void>(),
  });
}

function answer(
  contents: FakeContents,
  given: unknown,
  frame: { origin: string } = contents.mainFrame,
): void {
  const handler = listen.mock.calls.find(
    ([channel]) => channel === QUIT_ANSWER_MESSAGE,
  )?.[1];
  handler?.({ sender: contents, senderFrame: frame }, given);
}

describe("QuitBroker", () => {
  let broker: QuitBroker;
  let warn: Mock<(message: string) => void>;
  let onAsking: Mock<() => void>;

  beforeEach(() => {
    vi.useFakeTimers();
    listen.mockReset();
    warn = vi.fn();
    onAsking = vi.fn();
    broker = new QuitBroker({
      logger: { warn },
      isTrustedOrigin: (origin) => origin === ORIGIN,
      answerWithinMs: ANSWER_WITHIN_MS,
      onAsking,
    });
    broker.listen();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function attached(): FakeContents {
    const contents = fakeContents();
    broker.attach(contents);
    return contents;
  }

  it("quits at once without a page to ask", async () => {
    await expect(broker.ask("app")).resolves.toBe("quit");
  });

  it("asks the page, and quits when it answers quit", async () => {
    const contents = attached();

    const asked = broker.ask("app");
    expect(contents.send.mock.calls).toEqual([[QUIT_REQUEST_MESSAGE, "app"]]);
    answer(contents, "quit");

    await expect(asked).resolves.toBe("quit");
    expect(onAsking).not.toHaveBeenCalled();
  });

  it("quits when the page does not answer within 500 ms", async () => {
    attached();

    const asked = broker.ask("app");
    let settled = false;
    void asked.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    await expect(asked).resolves.toBe("quit");
  });

  it("waits for the user once the page is asking, and keeps the app on keep", async () => {
    const contents = attached();

    const asked = broker.ask("app");
    answer(contents, "asking");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(onAsking).toHaveBeenCalledOnce();
    answer(contents, "keep");

    await expect(asked).resolves.toBe("keep");
  });

  it("quits when the user chooses quit after the page asked", async () => {
    const contents = attached();

    const asked = broker.ask("app");
    answer(contents, "asking");
    answer(contents, "quit");

    await expect(asked).resolves.toBe("quit");
  });

  it("refuses an answer from an untrusted origin, a subframe, or that is not an answer", async () => {
    const contents = attached();

    const asked = broker.ask("app");
    answer(contents, "keep", { origin: "https://evil.example" });
    answer(contents, "keep", { origin: ORIGIN });
    answer(contents, "stay");
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);

    await expect(asked).resolves.toBe("quit");
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("refuses an answer from another page than the one asked", async () => {
    attached();
    const other = fakeContents();

    const asked = broker.ask("app");
    answer(other, "keep");
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);

    await expect(asked).resolves.toBe("quit");
  });

  it.each(["did-navigate", "render-process-gone", "destroyed"])(
    "keeps the app when the page asked is gone (%s) during the question",
    async (gone) => {
      const contents = attached();

      const asked = broker.ask("app");
      answer(contents, "asking");
      contents.emit(gone);

      await expect(asked).resolves.toBe("keep");
    },
  );

  it("quits without asking a page that was destroyed", async () => {
    const contents = attached();
    contents.emit("destroyed");

    await expect(broker.ask("app")).resolves.toBe("quit");
    expect(contents.send).not.toHaveBeenCalled();
  });

  it("gives a second request during the question the same answer, asking once", async () => {
    const contents = attached();

    const first = broker.ask("app");
    answer(contents, "asking");
    const second = broker.ask("app");
    answer(contents, "keep");

    expect(second).toBe(first);
    await expect(second).resolves.toBe("keep");
    expect(contents.send).toHaveBeenCalledOnce();
  });

  it("asks again after a question was answered", async () => {
    const contents = attached();

    const first = broker.ask("app");
    answer(contents, "keep");
    await first;
    const second = broker.ask("app");
    answer(contents, "quit");

    await expect(second).resolves.toBe("quit");
    expect(contents.send).toHaveBeenCalledTimes(2);
  });

  it("ignores an answer when nothing was asked", async () => {
    const contents = attached();
    answer(contents, "keep");

    const asked = broker.ask("app");
    answer(contents, "quit");

    await expect(asked).resolves.toBe("quit");
  });

  it("asks the page about the window when it is the window that closes", async () => {
    const contents = attached();

    const asked = broker.ask("window");
    answer(contents, "asking");
    answer(contents, "quit");

    await expect(asked).resolves.toBe("quit");
    expect(contents.send.mock.calls).toEqual([
      [QUIT_REQUEST_MESSAGE, "window"],
    ]);
  });

  it("lets the window close when the page does not answer within 500 ms", async () => {
    attached();

    const asked = broker.ask("window");
    await vi.advanceTimersByTimeAsync(ANSWER_WITHIN_MS);

    await expect(asked).resolves.toBe("quit");
  });

  it("keeps a window that closes while the page asks about the app, without a second question", async () => {
    const contents = attached();

    const app = broker.ask("app");
    answer(contents, "asking");
    await expect(broker.ask("window")).resolves.toBe("keep");
    answer(contents, "quit");

    await expect(app).resolves.toBe("quit");
    expect(contents.send).toHaveBeenCalledOnce();
  });

  it("keeps the window and asks about the app when the app quits while the page asks about the window", async () => {
    const contents = attached();

    const window = broker.ask("window");
    answer(contents, "asking");
    const app = broker.ask("app");
    await expect(window).resolves.toBe("keep");
    answer(contents, "asking");
    answer(contents, "quit");

    await expect(app).resolves.toBe("quit");
    expect(contents.send.mock.calls).toEqual([
      [QUIT_REQUEST_MESSAGE, "window"],
      [QUIT_REQUEST_MESSAGE, "app"],
    ]);
    expect(onAsking).toHaveBeenCalledTimes(2);
  });

  it("quits without asking the page when the person just agreed to it elsewhere, for a short while", async () => {
    const contents = attached();

    broker.agree();
    await expect(broker.ask("app")).resolves.toBe("quit");
    expect(contents.send).not.toHaveBeenCalled();

    vi.advanceTimersByTime(5000);
    const asked = broker.ask("app");
    expect(contents.send).toHaveBeenCalledOnce();
    answer(contents, "asking");
    answer(contents, "keep");
    await expect(asked).resolves.toBe("keep");
  });
});
