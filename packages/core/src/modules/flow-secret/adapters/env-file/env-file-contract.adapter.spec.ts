import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { EnvFilePort } from "@repo/core/modules/flow-secret/adapters/env-file/env-file.port";
import { InMemoryEnvFileAdapter } from "@repo/core/modules/flow-secret/adapters/env-file/in-memory-env-file.adapter";
import { NodeEnvFileAdapter } from "@repo/core/modules/flow-secret/adapters/env-file/node-env-file.adapter";
import { afterEach, describe, expect, it } from "vitest";

interface Bench {
  port: EnvFilePort;
  root: string;
  put: (values: Record<string, string>) => Promise<void>;
  spoil: () => Promise<void>;
}

const folders: string[] = [];

async function folder(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "verdikt-env-file-"));
  folders.push(root);
  return root;
}

async function onDisk(): Promise<Bench> {
  const root = await folder();
  const file = join(root, ".env");
  return {
    port: new NodeEnvFileAdapter(),
    root,
    put: (values) =>
      writeFile(
        file,
        Object.entries(values)
          .map(([name, value]) => `${name}=${value}\n`)
          .join(""),
      ),
    spoil: async () => {
      await mkdir(file);
    },
  };
}

function inMemory(): Promise<Bench> {
  const port = new InMemoryEnvFileAdapter();
  const root = "/repo";
  return Promise.resolve({
    port,
    root,
    put: (values) => {
      port.put(root, values);
      return Promise.resolve();
    },
    spoil: () => {
      port.breakAt(root);
      return Promise.resolve();
    },
  });
}

async function valuesOf(text: string): Promise<Record<string, string> | null> {
  const root = await folder();
  await writeFile(join(root, ".env"), text);
  const read = await new NodeEnvFileAdapter().read(root);
  return read.state === "read" ? Object.fromEntries(read.values) : null;
}

afterEach(async () => {
  await Promise.all(
    folders.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe.each([
  ["NodeEnvFileAdapter", onDisk],
  ["InMemoryEnvFileAdapter", inMemory],
] as const)("%s", (_name, create) => {
  it("says a repo has no file", async () => {
    const { port, root } = await create();

    await expect(port.read(root)).resolves.toEqual({ state: "absent" });
  });

  it("reads the file as it is now, each time", async () => {
    const { port, root, put } = await create();
    await put({ API_KEY: "first-value" });
    await port.read(root);

    await put({ API_KEY: "second-value", OTHER: "1" });

    await expect(port.read(root)).resolves.toEqual({
      state: "read",
      values: new Map([
        ["API_KEY", "second-value"],
        ["OTHER", "1"],
      ]),
    });
  });

  it("says a file is there but cannot be read", async () => {
    const { port, root, spoil } = await create();
    await spoil();

    await expect(port.read(root)).resolves.toEqual({ state: "unreadable" });
  });
});

describe("NodeEnvFileAdapter on the text of a file", () => {
  it.each([
    { what: "double quotes", text: 'KEY="a # b"\n', values: { KEY: "a # b" } },
    { what: "single quotes", text: "KEY='a # b'\n", values: { KEY: "a # b" } },
    {
      what: "escaped quotes and line ends",
      text: 'KEY="a\\"b\\nc"\nB=2\n',
      values: { KEY: 'a"b\nc', B: "2" },
    },
    {
      what: "an unclosed quote",
      text: 'KEY="open\nB=2\n',
      values: { KEY: '"open', B: "2" },
    },
    { what: "the last of two", text: "KEY=1\nKEY=2\n", values: { KEY: "2" } },
    {
      what: "lines that assign nothing",
      text: "KEY\nnot a name=1\n=x\nB=2\n",
      values: { B: "2" },
    },
    { what: "export", text: "export KEY=value\n", values: { KEY: "value" } },
    {
      what: "comments",
      text: "# KEY=no\nKEY=yes # why\n",
      values: { KEY: "yes" },
    },
    {
      what: "an equal sign",
      text: "KEY=postgres://h/d?a=b==\n",
      values: { KEY: "postgres://h/d?a=b==" },
    },
    {
      what: "a value on several lines",
      text: 'KEY="one\ntwo"\nB=2\n',
      values: { KEY: "one\ntwo", B: "2" },
    },
    {
      what: "another variable, as written",
      text: "KEY=${OTHER}/x\n",
      values: { KEY: "${OTHER}/x" },
    },
    {
      what: "Windows line ends",
      text: "KEY=1\r\nB= \r\nC=3\r\n",
      values: { KEY: "1", B: "", C: "3" },
    },
    {
      what: "a byte order mark",
      text: "\uFEFFKEY=1\nB=2\n",
      values: { KEY: "1", B: "2" },
    },
    {
      what: "a blank value",
      text: "KEY= \nexport B=\t\nC=3\n",
      values: { KEY: "", B: "", C: "3" },
    },
  ])("reads $what", async ({ text, values }) => {
    await expect(valuesOf(text)).resolves.toEqual(values);
  });
});
