import {
  fetchFailureOf,
  listenerOf,
} from "@repo/core/modules/git/adapters/git/git-fetch.mapper";
import type { RunOutput } from "@repo/core/modules/process/process.service";
import { describe, expect, it, vi } from "vitest";

const encoder = new TextEncoder();

function killedAfter(stderr: string): RunOutput {
  return {
    exit: { code: null, signal: "SIGTERM", error: null },
    output: encoder.encode(""),
    stderr: encoder.encode(stderr),
    truncated: false,
    timedOut: true,
  };
}

describe("fetchFailureOf", () => {
  it.each([
    { what: "nothing", stderr: "", outcome: "unheard" },
    {
      what: "a connection that timed out",
      stderr:
        "ssh: connect to host example.com port 22: Operation timed out\r\nfatal: Could not read from remote repository.\n",
      outcome: "unheard",
    },
    {
      what: "what the remote says as it prepares",
      stderr: "remote: Enumerating objects: 3, done.\n",
      outcome: "failed",
    },
    {
      what: "a transfer cut short",
      stderr:
        "warning: added a host\r\nReceiving objects:   1% (1/90)\rReceiving objects:   2% (2/90)\r",
      outcome: "failed",
    },
  ])("is $outcome when git printed $what", ({ stderr, outcome }) => {
    expect(fetchFailureOf(killedAfter(stderr), "origin").outcome).toBe(outcome);
  });

  it("is failed when git could not be launched", () => {
    expect(fetchFailureOf(null, "origin")).toEqual({
      outcome: "failed",
      told: { remote: "origin", code: null, timedOut: false, stderr: "" },
    });
  });

  it("tells the last of each progress line only", () => {
    const { told } = fetchFailureOf(
      killedAfter(
        "a host\r\nremote: Counting: 50%\rremote: Counting: 100%, done.\nReceiving objects: 1%\rReceiving objects: 2%",
      ),
      "origin",
    );

    expect(told.stderr).toBe(
      "a host\r\nremote: Counting: 100%, done.\nReceiving objects: 2%",
    );
  });
});

describe("listenerOf", () => {
  it("tells the first words of the remote, and nothing else git prints", () => {
    const onHeard = vi.fn<() => void>();
    const listen = listenerOf(onHeard);

    listen(encoder.encode("warning: added a host\r\n"));
    expect(onHeard).not.toHaveBeenCalled();

    listen(encoder.encode("remote: Enumerating objects: 3, done.\n"));
    expect(onHeard).toHaveBeenCalledOnce();
  });
});
