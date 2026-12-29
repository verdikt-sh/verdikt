import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { checkMembers } from "./doc-members.mts";

const SOURCES = [
  `export abstract class StoreBase { protected readonly log = 1; public close(): void {} }
   export class TaskService extends StoreBase {
     public constructor(private readonly db: Db, input: Input) { super(); }
     public static of(): void {}
     public lockOf(taskId: string): Lock { return this.db.lockOf(taskId); }
     public get size(): number { return 0; }
   }`,
  `interface Earlier { leftSince(): void }
   export interface History extends Earlier, Pick<Later, "at"> { placesOf(): void }`,
  `type Closing = { close(): void };
   export type AccountPort = { status(): void } & Closing;`,
  `export enum Phase { Begun, Over }`,
  `import { Emitter } from "node:events";
   export class PokeService extends Emitter { public poke() {} }`,
  `export class SyncService { public pull(): void {} }`,
  `export class SyncService { public push(): void {} }`,
];

const check = (text: string) => {
  const { checked, problems } = checkMembers(
    [{ file: "GLOSSARY-MAP.md", text }],
    SOURCES,
  );
  return {
    checked,
    reasons: problems.map(({ line, reason }) => `${line}: ${reason}`),
  };
};

describe("checkMembers", () => {
  test("accepts a method, a getter, a property the constructor keeps and an inherited member", () => {
    assert.deepEqual(
      check(
        "`TaskService.lockOf`, `TaskService.lockOf(taskId)`, `TaskService.of`, `TaskService.size`,\n`TaskService.db` and `TaskService.close()`.",
      ),
      { checked: 6, reasons: [] },
    );
  });

  test("accepts the members of an interface, a type and an enum", () => {
    assert.deepEqual(
      check("`Earlier.leftSince`, `AccountPort.close`, `Phase.Over`."),
      { checked: 3, reasons: [] },
    );
  });

  test("reports a member the class does not have, on its line", () => {
    assert.deepEqual(
      check(
        "First.\nIt asks `TaskService.lockedFolderOf` for the folder, and `TaskService.input`.",
      ),
      {
        checked: 2,
        reasons: [
          "2: `TaskService.lockedFolderOf`: TaskService has no such member",
          "2: `TaskService.input`: TaskService has no such member",
        ],
      },
    );
  });

  test("reports a service, a port or another role no code declares", () => {
    assert.deepEqual(check("`BillingService.charge` and `BillPort.send`."), {
      checked: 2,
      reasons: [
        "1: `BillingService.charge`: no code declares BillingService",
        "1: `BillPort.send`: no code declares BillPort",
      ],
    });
  });

  test("accepts a member either of two classes of the same name has", () => {
    assert.deepEqual(
      check("`SyncService.pull`, `SyncService.push`, `SyncService.stop`."),
      {
        checked: 3,
        reasons: ["1: `SyncService.stop`: SyncService has no such member"],
      },
    );
  });

  test("leaves alone what it cannot read whole, files, and names the repo does not declare", () => {
    assert.deepEqual(
      check(
        "`PokeService.emit`, `History.at`, `GLOSSARY.md`, `Object.values`, `Intl.NumberFormat`, TaskService.gone and `a TaskService.gone`.",
      ),
      { checked: 0, reasons: [] },
    );
  });
});
