import {
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { type AddressInfo, createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CommandClient, type CommandWorld } from "@repo/cli/command-client";
import {
  COMMAND_FOLDER,
  COMMAND_PLACE_FILE,
  COMMAND_PROTOCOL,
  type CommandFrame,
  LineSplitter,
} from "@repo/host/command/command-frames";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface Ran {
  readonly exit: number;
  readonly out: string;
  readonly err: string;
  readonly gestures: readonly (readonly string[])[];
}

function parsed(text: string): unknown {
  return JSON.parse(text);
}

describe("CommandClient", () => {
  let home: string;
  let heard: unknown[];
  let servers: Server[];

  beforeEach(async () => {
    home = await realpath(await mkdtemp(join(tmpdir(), "vk-cli-")));
    heard = [];
    servers = [];
  });

  afterEach(async () => {
    for (const server of servers) {
      server.close();
    }
    await rm(home, { recursive: true, force: true });
  });

  async function run(
    argv: readonly string[],
    given: Partial<CommandWorld> = {},
  ): Promise<Ran> {
    let out = "";
    let err = "";
    const gestures: (readonly string[])[] = [];
    const exit = await new CommandClient({
      argv,
      env: { VERDIKT_COMMAND_HOME: home },
      cwd: "/here",
      pid: 42,
      width: 80,
      tty: false,
      signal: new AbortController().signal,
      stdin: () => Promise.resolve(null),
      version: () => Promise.resolve("1.2.3"),
      out: (written) => {
        out += String(written);
      },
      err: (text) => {
        err += text;
      },
      confirm: () => Promise.resolve("y"),
      hidden: () => Promise.resolve("s3cr3t"),
      runGesture: ({ command, argv: words }) => {
        gestures.push([command, ...words]);
        return Promise.resolve({ exit: 0, said: "" });
      },
      openApp: () => Promise.reject(new Error("nobody asked for it")),
      pause: () => Promise.resolve(),
      ...given,
    }).run();
    return { exit, out, err, gestures };
  }

  async function appAnswers(...frames: readonly CommandFrame[]): Promise<void> {
    const path = join(home, "a.sock");
    const waiting = [...frames];
    const server = createServer((socket) => {
      const lines = new LineSplitter();
      socket.on("error", () => {
        socket.destroy();
      });
      socket.on("data", (chunk: Buffer) => {
        for (const line of lines.push(chunk)) {
          heard.push(parsed(line));
          let frame = waiting.shift();
          while (frame !== undefined) {
            socket.write(`${JSON.stringify(frame)}\n`);
            if (frame.kind === "confirm" || frame.kind === "hidden") {
              return;
            }
            frame = waiting.shift();
          }
          socket.end();
        }
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(path, resolve);
    });
    await mkdir(join(home, COMMAND_FOLDER));
    await writeFile(
      join(home, COMMAND_FOLDER, COMMAND_PLACE_FILE),
      JSON.stringify({ v: COMMAND_PROTOCOL, socket: path, token: "t" }),
    );
  }

  async function sessionAnswers(
    status: number,
    body: string,
  ): Promise<{ VERDIKT_HOOK_URL: string; VERDIKT_HOOK_TOKEN: string }> {
    const server = createHttpServer((request, response) => {
      heard.push(request.url, request.headers.authorization);
      request.resume();
      request.on("end", () => {
        response.writeHead(status).end(body);
      });
    });
    servers.push(server);
    const address = await new Promise<AddressInfo | string | null>(
      (resolve) => {
        server.listen(0, "127.0.0.1", () => {
          resolve(server.address());
        });
      },
    );
    const port: unknown = Reflect.get(Object(address), "port");
    return {
      VERDIKT_HOOK_URL: `http://127.0.0.1:${String(port)}`,
      VERDIKT_HOOK_TOKEN: "hook",
    };
  }

  it("sends the words with the token of the host, and prints what comes back", async () => {
    await appAnswers(
      { kind: "out", text: "ID  TITLE" },
      { kind: "err", text: "Careful." },
      { kind: "exit", code: 1 },
    );

    await expect(run(["task", "list"])).resolves.toMatchObject({
      exit: 1,
      out: "ID  TITLE\n",
      err: "Careful.\n",
    });
    expect(heard).toEqual([
      {
        v: COMMAND_PROTOCOL,
        token: "t",
        argv: ["task", "list"],
        cwd: "/here",
        pid: 42,
        width: 80,
        tty: false,
        name: "verdikt",
        stdin: null,
      },
    ]);
  });

  it("answers what the host asks, a hidden value included", async () => {
    await appAnswers(
      { kind: "confirm", text: "Sure? " },
      { kind: "hidden", text: "Value: " },
      { kind: "exit", code: 0 },
    );

    await expect(run(["x"], { tty: true })).resolves.toMatchObject({
      exit: 0,
      out: "",
      err: "",
    });
    expect(heard.slice(1)).toEqual([{ answer: "y" }, { answer: "s3cr3t" }]);
  });

  it("says that Verdikt is not open, and still helps", async () => {
    await expect(run(["task", "list"])).resolves.toMatchObject({
      exit: 4,
      err: "Verdikt is not open.\nTry: verdikt app open\n",
    });
    await expect(run(["help", "task"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("task archive"),
    });
    await expect(run([])).resolves.toMatchObject({ exit: 0 });
  });

  it("opens the app for a person, then waits until it answers", async () => {
    const opened: string[] = [];
    let pauses = 0;
    const ran = await run(["app", "open"], {
      env: { VERDIKT_COMMAND_HOME: home, VERDIKT_COMMAND_APP: "/opt/verdikt" },
      openApp: (app) => {
        opened.push(app);
        return Promise.resolve(true);
      },
      pause: async () => {
        pauses += 1;
        if (pauses === 2) {
          await appAnswers(
            { kind: "out", text: "Verdikt is open." },
            { kind: "exit", code: 0 },
          );
        }
      },
    });
    expect(ran).toMatchObject({ exit: 0, out: "Verdikt is open.\n", err: "" });
    expect(opened).toEqual(["/opt/verdikt"]);
    expect(pauses).toBe(2);
  });

  it.each([
    ["it runs from its source", "", true, "runs from its source"],
    ["it cannot start", "/opt/verdikt", false, "did not open"],
    ["it never answers", "/opt/verdikt", true, "did not open"],
  ])("says so when %s", async (_, app, starts, said) => {
    await expect(
      run(["app", "open"], {
        env: { VERDIKT_COMMAND_HOME: home, VERDIKT_COMMAND_APP: app },
        openApp: () => Promise.resolve(starts),
      }),
    ).resolves.toMatchObject({ exit: 4, err: expect.stringContaining(said) });
  });

  it("gives the completion of a shell while the app is closed", async () => {
    await expect(run(["completion", "zsh"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("compdef _verdikt"),
    });
  });

  it("never says it is done when the connection is cut", async () => {
    await appAnswers({ kind: "out", text: "Half" });
    await expect(run(["task", "list"])).resolves.toMatchObject({
      exit: 4,
      err: expect.stringContaining("Look in the app"),
    });
  });

  it("takes the door of its session before the one of the person", async () => {
    await appAnswers({ kind: "exit", code: 0 });
    const env = await sessionAnswers(200, '{"kind":"exit","code":3}\n');

    await expect(
      run(["task", "list"], { env: { ...env, VERDIKT_COMMAND_HOME: home } }),
    ).resolves.toMatchObject({ exit: 3 });
    expect(heard).toEqual(["/command", "Bearer hook"]);
  });

  it.each([
    ["task", "list"],
    ["output", "a=b"],
    ["flow", "answer", "ship"],
  ])(
    "leaves the command %s %s in the mailbox of a session that has one, which its network may not reach",
    async (...argv) => {
      const requests = join(home, "requests");
      const answers = join(home, "answers");
      await mkdir(requests);
      await mkdir(answers);
      const env = {
        ...(await sessionAnswers(200, '{"kind":"exit","code":3}\n')),
        VERDIKT_COMMAND: "/plugin/verdikt",
        VERDIKT_COMMAND_REQUESTS: requests,
        VERDIKT_COMMAND_ANSWERS: answers,
      };

      const ran = run(argv, { env });
      const asked = await vi.waitFor(async () => {
        const [name = ""] = await readdir(requests);
        expect(name).toMatch(/\.json$/u);
        return name;
      });
      await writeFile(
        join(answers, asked.replace(".json", ".ndjson")),
        '{"kind":"exit","code":0}\n',
      );

      await expect(ran).resolves.toMatchObject({ exit: 0, gestures: [] });
      expect(heard).toEqual([]);
    },
  );

  it("says why a session is refused", async () => {
    const env = await sessionAnswers(403, "");
    await expect(run(["task", "list"], { env })).resolves.toMatchObject({
      exit: 1,
      err: "This Verdikt session has ended.\n",
    });
  });

  it("hands to the command of the session only what the door cannot record", async () => {
    const env = {
      VERDIKT_COMMAND: "/plugin/verdikt",
      VERDIKT_COMMAND_HOME: home,
    };
    const { gestures } = await run(["output", "a=b", "--json"], { env });
    expect(gestures).toEqual([["/plugin/verdikt", "output", "a=b"]]);
    for (const argv of [
      ["friction", "slow", "--json"],
      ["diagnostics"],
      ["flow", "check", "ship"],
      ["flow", "list"],
    ]) {
      const ran = await run(argv, { env });
      expect(ran.gestures).toEqual([]);
    }
  });

  it.each([
    { exit: 0, out: '{"message":"Recorded a."}\n', err: "" },
    {
      exit: 1,
      out: "",
      err: '{"error":{"code":"COMMAND.FAILED","message":"Recorded a.","help":null}}\n',
    },
  ])(
    "says with --json what the command of the session said, exit $exit",
    async ({ exit, out, err }) => {
      const captured: boolean[] = [];
      const given: Partial<CommandWorld> = {
        env: { VERDIKT_COMMAND: "/plugin/verdikt" },
        runGesture: (gesture) => {
          captured.push(gesture.captured);
          return Promise.resolve({ exit, said: "Recorded a.\n" });
        },
      };
      await expect(
        run(["output", "a=b", "--json"], given),
      ).resolves.toMatchObject({ exit, out, err });
      await expect(run(["output", "a=b"], given)).resolves.toMatchObject({
        exit,
        out: "",
        err: "",
      });
      expect(captured).toEqual([true, false]);
    },
  );

  it("answers unknown words of help with one error, not every command, as data", async () => {
    const { exit, out, err } = await run(["help", "zzz", "qqq", "--json"]);
    expect(exit).toBe(2);
    expect(out).toBe("");
    expect(JSON.parse(err)).toEqual({
      error: {
        code: "COMMAND.MISTYPED",
        message: 'No command matches "zzz qqq".',
        help: "verdikt help",
      },
    });
  });

  it("reads the input only when the words ask for it", async () => {
    let read = 0;
    const stdin = (): Promise<string | null> => {
      read += 1;
      return Promise.resolve("text");
    };
    await appAnswers();
    await run(["task", "list"], { stdin });
    await run(["comment", "add", "--", "-"], { stdin });
    expect(read).toBe(0);
    await run(["comment", "add", "-"], { stdin });
    await run(["secret", "set", "A", "--stdin"], { stdin });
    expect(read).toBe(2);
  });

  it("refuses more text than the host reads", async () => {
    await expect(
      run(["comment", "add", "a.md", "x".repeat(1024 * 1024)]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("too much text"),
    });
  });

  it("says its version while the app is closed", async () => {
    for (const word of ["--version", "-v", "version"]) {
      await expect(run([word])).resolves.toMatchObject({
        exit: 0,
        out: "version  1.2.3\nVerdikt is not open.\n",
      });
    }
  });

  it("calls itself by the name it was typed with, and verdikt in a session", async () => {
    const env = {
      VERDIKT_COMMAND_HOME: home,
      VERDIKT_COMMAND_NAME: "verdikt-beta",
    };
    await expect(run(["task", "list"], { env })).resolves.toMatchObject({
      err: "Verdikt is not open.\nTry: verdikt-beta app open\n",
    });
    const help = await run(["help", "task", "list"], { env });
    expect(help.out).toContain("verdikt-beta task list");
    await appAnswers({ kind: "exit", code: 0 });
    await run(["task", "list"], { env });
    expect(heard.at(-1)).toMatchObject({ name: "verdikt-beta" });
  });

  it("answers in JSON when asked, whoever answers", async () => {
    const closed = await run(["task", "list", "--json"]);
    expect(parsed(closed.err)).toMatchObject({
      error: { code: "COMMAND.NOT_OPEN", help: "verdikt app open" },
    });
    const help = await run(["help", "task", "list", "--json"]);
    expect(parsed(help.out)).toMatchObject({
      commands: [{ command: "task list" }],
    });
    const completion = await run(["completion", "zsh", "--json"]);
    expect(parsed(completion.out)).toMatchObject({ shell: "zsh" });
    const env = await sessionAnswers(403, "");
    const ended = await run(["task", "list", "--json"], { env });
    expect(parsed(ended.err)).toMatchObject({
      error: { code: "COMMAND.SESSION_ENDED" },
    });
  });
});
