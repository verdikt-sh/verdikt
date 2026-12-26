import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";

import { checksFor } from "./lint-staged.config.mts";
import type { ServerCalls } from "./server-calls-list.mts";
import { serverCallProblems, touchesServerCalls } from "./server-calls.mts";

const MODULES = "packages/core/src/modules";
const TASK = `${MODULES}/task/task.service.ts`;

const LIST: ServerCalls = {
  modules: {
    server: "owns the calls",
    sync: "carries the writes",
  },
  waits: {
    "ServerSource.fetch > ServerService.readDocument":
      "the document of another member",
  },
  connections: {
    [`${MODULES}/server/adapters/server-api/http.client.ts`]:
      "the calls of the server module",
  },
};

const BASE = {
  [`${MODULES}/server/adapters/server-api/http.client.ts`]: `
export const ask = (origin: string) => fetch(origin);
`,
  "packages/core/tsconfig.json": JSON.stringify({
    compilerOptions: {
      strict: true,
      target: "es2024",
      lib: ["es2024", "dom"],
      module: "preserve",
      moduleResolution: "bundler",
      types: [],
      paths: { "@repo/core/*": ["./src/*"] },
    },
    include: ["src"],
  }),
  "packages/host/tsconfig.json": JSON.stringify({ include: ["src"] }),
  [`${MODULES}/server/adapters/server-api/server-api.port.ts`]: `
export interface ServerApiPort {
  me(): Promise<string>;
  readDocument(id: string): Promise<string>;
}
`,
  [`${MODULES}/server/server.service.ts`]: `
import type { ServerApiPort } from "@repo/core/modules/server/adapters/server-api/server-api.port";
export class ServerService {
  public constructor(private readonly api: ServerApiPort) {}
  public connection(): Promise<string | null> {
    return Promise.resolve(null);
  }
  public async check(): Promise<void> {
    await this.api.me();
  }
  public checkLater(): void {
    void this.check();
  }
  public async refresh(): Promise<void> {
    void this.check();
    await this.check();
  }
  public readDocument(id: string): Promise<string> {
    return this.call(() => this.api.readDocument(id));
  }
  public async call<Value>(send: () => Promise<Value>): Promise<Value> {
    await this.check();
    return send();
  }
}
`,
  [`${MODULES}/sync/sync.service.ts`]: `
import type { ServerService } from "@repo/core/modules/server/server.service";
export class SyncService {
  public constructor(private readonly server: ServerService) {}
  public async putBack(id: string): Promise<string> {
    return this.server.readDocument(id);
  }
  public async refresh(): Promise<void> {
    await this.server.refresh();
  }
  public wake(): void {
    void this.server.check();
  }
}
`,
  [`${MODULES}/team/source.service.ts`]: `
import type { ServerService } from "@repo/core/modules/server/server.service";
export interface Source {
  fetch(id: string): Promise<string>;
}
export class ServerSource implements Source {
  public constructor(private readonly server: ServerService) {}
  public fetch(id: string): Promise<string> {
    return this.server.readDocument(id);
  }
}
`,
  [`${MODULES}/team/team.service.ts`]: `
import type { Source } from "@repo/core/modules/team/source.service";
export class TeamService {
  public constructor(private readonly source: Source) {}
  public async document(id: string): Promise<string> {
    return this.source.fetch(id);
  }
}
`,
};

function taskService(body: string): string {
  return `import type { ServerService } from "@repo/core/modules/server/server.service";
import type { SyncService } from "@repo/core/modules/sync/sync.service";
import type { TeamService } from "@repo/core/modules/team/team.service";
export class TaskService {
  public constructor(
    private readonly server: ServerService,
    private readonly sync: SyncService,
    private readonly team: TeamService,
  ) {}
${body}
}
`;
}

describe("server-calls", () => {
  const workspaces: string[] = [];

  function problemsWith(files: Record<string, string>, list = LIST): string[] {
    const workspace = realpathSync(
      mkdtempSync(join(tmpdir(), "verdikt-server-calls-")),
    );
    workspaces.push(workspace);
    for (const [path, body] of Object.entries({ ...BASE, ...files })) {
      const target = join(workspace, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, body);
    }
    return serverCallProblems(workspace, list).map(
      ({ at, message }) => `${at}: ${message}`,
    );
  }

  const task = (body: string): string[] =>
    problemsWith({ [TASK]: taskService(body) });

  after(() => {
    for (const workspace of workspaces) {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  test("accepts the sync, the exception listed, and what reads locally", () => {
    assert.deepEqual(
      task("  public here() {\n    return this.server.connection();\n  }"),
      [],
    );
  });

  test("refuses a direct call to the server", () => {
    assert.deepEqual(
      task("  public open() {\n    return this.server.readDocument('a');\n  }"),
      [
        `${TASK}:11: TaskService.open calls the server (TaskService.open > ServerService.readDocument > ServerApiPort.readDocument)`,
      ],
    );
  });

  for (const [why, call] of [
    ["a call it does not wait for", "void this.server.check()"],
    ["a function that starts one", "this.server.checkLater()"],
    ["an optional call", "return this.server?.check()"],
    ["a call by its name in brackets", "return this.server['check']()"],
    ["a method handed over", "return [1].map(this.server.check)"],
    [
      "a method taken out under its own name",
      "const { check } = this.server;\n    return check()",
    ],
    [
      "a method taken out",
      "const { check: ask } = this.server;\n    return ask()",
    ],
  ] as const) {
    test(`refuses ${why}`, () => {
      const [problem = "", ...others] = task(
        `  public open() {\n    ${call};\n  }`,
      );
      assert.match(problem, /TaskService\.open calls the server/u);
      assert.deepEqual(others, []);
    });
  }

  test("refuses to wait for the server through a module that may call it", () => {
    assert.deepEqual(
      task("  public open() {\n    return this.sync.putBack('a');\n  }"),
      [
        `${TASK}:11: TaskService.open waits for the server (TaskService.open > SyncService.putBack > ServerService.readDocument > ServerApiPort.readDocument)`,
      ],
    );
  });

  test("refuses to wait for the server through an exception and its port", () => {
    assert.deepEqual(
      task("  public open() {\n    return this.team.document('a');\n  }"),
      [
        `${TASK}:11: TaskService.open waits for the server (TaskService.open > TeamService.document > Source.fetch > ServerSource.fetch > ServerService.readDocument > ServerApiPort.readDocument)`,
      ],
    );
  });

  test("refuses to wait for a function that starts a call, then waits for one", () => {
    const [problem = ""] = task(
      "  public open() {\n    return this.sync.refresh();\n  }",
    );
    assert.match(problem, /TaskService\.open waits for the server/u);
  });

  for (const [why, call] of [
    ["starts work it does not wait for", "this.sync.wake()"],
    ["voids what it starts", "void this.sync.putBack('a').catch(() => null)"],
    ["voids several at once", "void Promise.all([this.sync.putBack('a')])"],
    [
      "voids a function that waits",
      "void (async () => { await this.sync.putBack('a'); })()",
    ],
    ["drops the promise", "this.sync.putBack('a').catch(() => null)"],
  ] as const) {
    test(`accepts a caller that ${why}`, () => {
      assert.deepEqual(task(`  public open() {\n    ${call};\n  }`), []);
    });
  }

  const later = (call: string): string[] =>
    task(
      `  public open() {\n    ${call};\n  }\n  private async later() {\n    await this.sync.putBack('a');\n  }`,
    );

  test("accepts a private function that waits when every caller voids it", () => {
    assert.deepEqual(later("void this.later()"), []);
  });

  test("refuses a private function that waits when a caller waits for it", () => {
    const [problem = "", ...others] = later("return this.later()");
    assert.match(problem, /TaskService\.later waits for the server/u);
    assert.deepEqual(others, []);
  });

  test("follows every port of the server api, and a call written as a property", () => {
    const [problem = "", ...others] = problemsWith({
      [`${MODULES}/server/adapters/server-api/server-api.port.ts`]: `${BASE[`${MODULES}/server/adapters/server-api/server-api.port.ts`]}
export interface BlobPort {
  get: (id: string) => Promise<string>;
}
`,
      [TASK]: `import type { BlobPort } from "@repo/core/modules/server/adapters/server-api/server-api.port";
export const open = (blobs: BlobPort) => blobs.get("a");
`,
    });
    assert.match(problem, /open calls the server \(open > BlobPort\.get\)/u);
    assert.deepEqual(others, []);
  });

  test("throws on an import of the repo it cannot find rather than skip it", () => {
    assert.throws(
      () =>
        problemsWith({
          [TASK]: 'import type { Gone } from "@repo/core/modules/gone";\n',
        }),
      /task\.service\.ts:1 imports @repo\/core\/modules\/gone, not found/u,
    );
  });

  test("accepts a wait listed with its reason", () => {
    const body = "  public open() {\n    return this.sync.putBack('a');\n  }";
    assert.deepEqual(
      problemsWith(
        { [TASK]: taskService(body) },
        {
          ...LIST,
          waits: {
            ...LIST.waits,
            "TaskService.open > SyncService.putBack": "a restore",
          },
        },
      ),
      [],
    );
  });

  test("ignores the specs", () => {
    const body = "  public open() {\n    return this.server.check();\n  }";
    assert.deepEqual(
      problemsWith({
        [`${MODULES}/task/task.service.spec.ts`]: taskService(body),
      }),
      [],
    );
  });

  for (const [why, source] of [
    ["fetch", "export const ask = () => fetch('https://a.test');"],
    ["fetch handed over", "export const ask = { fetch: globalThis.fetch };"],
    ["a socket", "export const ask = () => new WebSocket('wss://a.test');"],
    ["a network module", 'import { request } from "node:https";'],
    ["one loaded later", 'export const ask = () => import("ws");'],
    ["one exported again", 'export { request } from "undici";'],
  ] as const) {
    test(`refuses ${why} in a file that is not listed`, () => {
      const [problem = "", ...others] = problemsWith({ [TASK]: source });
      assert.match(
        problem,
        /^[^ ]*task\.service\.ts:1: opens a network connection, and is not listed/u,
      );
      assert.deepEqual(others, []);
    });
  }

  for (const [why, source] of [
    ["a type of a network module", 'import type { Server } from "node:http";'],
    [
      "a type imported inline",
      'import { type Server } from "node:http";\nexport type A = Server;',
    ],
    ["the type of fetch", "export type Fetch = typeof fetch;"],
    [
      "a method of ours named fetch",
      "export class Git {\n  fetch() {}\n  run() {\n    this.fetch();\n  }\n}",
    ],
  ] as const) {
    test(`accepts ${why}`, () => {
      assert.deepEqual(problemsWith({ [TASK]: source }), []);
    });
  }

  test("judges the host too", () => {
    const [problem = "", ...others] = problemsWith({
      "packages/host/src/rpc/ask.ts":
        'import type { ServerService } from "@repo/core/modules/server/server.service";\nexport const ask = (server: ServerService) => server.check();\n',
    });
    assert.match(problem, /^packages\/host\/src\/rpc\/ask\.ts:2: ask calls/u);
    assert.deepEqual(others, []);
  });

  test("refuses an entry nothing needs any more", () => {
    const unused = problemsWith(
      {},
      {
        modules: { ...LIST.modules, load: "sends the load" },
        waits: { ...LIST.waits, "A.a > B.b": "gone" },
        connections: { ...LIST.connections, "packages/core/src/a.ts": "gone" },
      },
    );
    assert.deepEqual(
      unused.map(
        (problem) => /: nothing needs (.*) any more/u.exec(problem)?.[1],
      ),
      ["load", "A.a > B.b", "packages/core/src/a.ts"],
    );
  });

  test("runs on the code of the core and of the host, not on their specs", () => {
    assert.ok(touchesServerCalls("packages/core/src/modules/a/a.service.ts"));
    assert.ok(touchesServerCalls("packages/host/src/main.ts"));
    assert.ok(touchesServerCalls("scripts/lint/server-calls-list.mts"));
    assert.ok(!touchesServerCalls("packages/core/src/libs/a.spec.ts"));
    assert.ok(!touchesServerCalls("packages/core/src/test-utils/a.ts"));
    assert.ok(!touchesServerCalls("apps/web/src/lib/host.ts"));
  });

  test("lint:touched runs it when such a file changed, and only then", () => {
    const command = "pnpm --loglevel silent lint:server-calls";
    assert.ok(checksFor(["packages/core/src/libs/a.ts"]).includes(command));
    assert.ok(!checksFor(["apps/web/src/lib/host.ts"]).includes(command));
  });
});
