import { EventEmitter } from "node:events";

import {
  PROBLEM_REPORT_MESSAGE,
  PROBLEM_REPORT_REQUEST,
} from "@repo/sdk/electron-bridge";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { ProblemReportBroker } from "./problem-report-broker.js";

const listen = vi.hoisted(() =>
  vi.fn<(channel: string, handler: (event: unknown) => void) => void>(),
);

vi.mock("electron", () => ({
  ipcMain: { on: listen },
}));

const ORIGIN = "verdikt-app://app";

type FakeContents = EventEmitter & {
  mainFrame: { origin: string };
  send: Mock<(channel: string, ask: unknown) => void>;
};

function fakeContents(): FakeContents {
  return Object.assign(new EventEmitter(), {
    mainFrame: { origin: ORIGIN },
    send: vi.fn<(channel: string, ask: unknown) => void>(),
  });
}

function request(
  contents: FakeContents,
  frame: { origin: string } = contents.mainFrame,
): void {
  const handler = listen.mock.calls.find(
    ([channel]) => channel === PROBLEM_REPORT_REQUEST,
  )?.[1];
  handler?.({ sender: contents, senderFrame: frame });
}

describe("ProblemReportBroker", () => {
  let broker: ProblemReportBroker;
  let warn: Mock<(message: string) => void>;

  beforeEach(() => {
    listen.mockReset();
    warn = vi.fn();
    broker = new ProblemReportBroker({
      logger: { warn },
      isTrustedOrigin: (origin) => origin === ORIGIN,
    });
    broker.listen();
  });

  function attached(): FakeContents {
    const contents = fakeContents();
    broker.attach(contents);
    return contents;
  }

  it("keeps an ask offered before any page asks, and hands it to the first request once", () => {
    const contents = attached();

    broker.offer("copy-diagnostics");
    expect(contents.send).not.toHaveBeenCalled();
    request(contents);
    request(contents);

    expect(contents.send.mock.calls).toEqual([
      [PROBLEM_REPORT_MESSAGE, "copy-diagnostics"],
    ]);
  });

  it("sends an ask at once to a page that listens", () => {
    const contents = attached();
    request(contents);

    broker.offer("copy-diagnostics");

    expect(contents.send.mock.calls).toEqual([
      [PROBLEM_REPORT_MESSAGE, "copy-diagnostics"],
    ]);
  });

  it("keeps only the last ask offered while nobody listens", () => {
    const contents = attached();

    broker.offer("copy-diagnostics");
    broker.offer("report");
    request(contents);

    expect(contents.send.mock.calls).toEqual([
      [PROBLEM_REPORT_MESSAGE, "report"],
    ]);
  });

  it("ignores a request from a page it does not trust or from a subframe", () => {
    const contents = attached();
    broker.offer("copy-diagnostics");

    request(contents, { origin: "https://evil.example" });
    request(contents, { origin: ORIGIN });

    expect(contents.send).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it.each(["did-navigate", "render-process-gone", "destroyed"])(
    "stops treating the page as listening after %s, and hands the ask to its next request",
    (gone) => {
      const contents = attached();
      request(contents);
      contents.emit(gone);

      broker.offer("copy-diagnostics");
      expect(contents.send).not.toHaveBeenCalled();
      request(contents);

      expect(contents.send.mock.calls).toEqual([
        [PROBLEM_REPORT_MESSAGE, "copy-diagnostics"],
      ]);
    },
  );
});
