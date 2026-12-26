import type {
  OpenInApp,
  OpenInAppKind,
  OpenInCatalog,
  OpenInEntry,
  OpenInItem,
} from "@repo/core/modules/open-in/domain/open-in/open-in.types";
import { OpenInListDomainService } from "@repo/core/modules/open-in/domain/services/open-in-list/open-in-list.domain-service";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type Action =
  | { kind: "add command"; id: string }
  | { kind: "detection"; works: boolean }
  | { kind: "install" | "uninstall"; id: string }
  | { kind: "move first" | "remove command" | "toggle"; id: string }
  | { kind: "save as it is" };

interface History {
  actions: readonly Action[];
}

interface Row {
  id: string;
  hidden: boolean;
}

interface State {
  installed: string[];
  works: boolean;
  stored: Row[];
}

const FILE_MANAGER = appOf("finder", "finder");

const APPS: OpenInApp[] = [
  appOf("terminal", "terminal"),
  FILE_MANAGER,
  appOf("zed", "editor"),
  appOf("vscode", "editor"),
];

const DEFAULT_ORDER = ["zed", "vscode", "finder", "terminal"];

const CATALOG: OpenInCatalog = {
  apps: APPS,
  fileManager: FILE_MANAGER,
  reveal: "select",
};

const COMMANDS = ["tmux", "vim"];
const MOVED = ["terminal", "vscode", "tmux"];

const EVERY_ACTION: Action[] = [
  { kind: "save as it is" },
  { kind: "detection", works: false },
  { kind: "detection", works: true },
  ...["zed", "vscode", "terminal"].flatMap((id): Action[] => [
    { kind: "install", id },
    { kind: "uninstall", id },
  ]),
  ...["zed", "vscode", "finder"].map((id): Action => ({ kind: "toggle", id })),
  ...MOVED.map((id): Action => ({ kind: "move first", id })),
  ...COMMANDS.flatMap((id): Action[] => [
    { kind: "add command", id },
    { kind: "remove command", id },
  ]),
];

function appOf(id: string, kind: OpenInAppKind): OpenInApp {
  return { id, name: `App ${id}`, kind, bundleId: null, command: null };
}

function isCommand(id: string): boolean {
  return COMMANDS.includes(id);
}

function shownRows({ installed, works, stored }: State): Row[] {
  const isShown = (id: string): boolean =>
    works ? installed.includes(id) : stored.some((row) => row.id === id);
  const rows = stored.filter(({ id }) => isCommand(id) || isShown(id));
  const added = DEFAULT_ORDER.filter(
    (id) =>
      !stored.some((row) => row.id === id) &&
      (works ? installed.includes(id) : id === FILE_MANAGER.id),
  ).map((id) => ({ id, hidden: false }));
  return [...rows, ...added];
}

function edited(rows: readonly Row[], action: Action): Row[] | null {
  switch (action.kind) {
    case "save as it is":
      return [...rows];
    case "toggle":
      return rows.map((row) =>
        row.id === action.id ? { ...row, hidden: !row.hidden } : row,
      );
    case "move first":
      return [
        ...rows.filter(({ id }) => id === action.id),
        ...rows.filter(({ id }) => id !== action.id),
      ];
    case "add command":
      return rows.some(({ id }) => id === action.id)
        ? [...rows]
        : [...rows, { id: action.id, hidden: false }];
    case "remove command":
      return rows.filter(({ id }) => id !== action.id);
    case "detection":
    case "install":
    case "uninstall":
      break;
  }
  return null;
}

function saved(state: State, rows: readonly Row[]): Row[] {
  const before = shownRows(state);
  const waiting = [...rows];
  const isAway = ({ id }: Row): boolean =>
    !isCommand(id) && !before.some((row) => row.id === id);
  const kept = state.stored.flatMap((row) => {
    if (isAway(row)) return [row];
    const next = waiting.shift();
    return next === undefined ? [] : [next];
  });
  return [...kept, ...waiting];
}

function after(state: State, action: Action): State {
  if (action.kind === "install") {
    return {
      ...state,
      installed: [...new Set([...state.installed, action.id])],
    };
  }
  if (action.kind === "uninstall") {
    return {
      ...state,
      installed: state.installed.filter((id) => id !== action.id),
    };
  }
  if (action.kind === "detection") return { ...state, works: action.works };
  const rows = edited(shownRows(state), action);
  return rows === null ? state : { ...state, stored: saved(state, rows) };
}

const START: State = {
  installed: ["finder", "vscode"],
  works: true,
  stored: [],
};

function statesOf({ actions }: History): State[] {
  let state = START;
  return [
    state,
    ...actions.map((action) => {
      state = after(state, action);
      return state;
    }),
  ];
}

function itemOf({ id, hidden }: Row): OpenInItem {
  if (isCommand(id)) {
    return { id, kind: "command", name: `Run ${id}`, command: `${id} {path}` };
  }
  const { kind, name } = appNamed(id);
  return { id, kind, name, hidden };
}

function entryOf(row: Row): OpenInEntry {
  const item = itemOf(row);
  return item.kind === "command"
    ? { ...item, kind: "command" }
    : { kind: "app", id: item.id, hidden: item.hidden };
}

function appNamed(id: string): OpenInApp {
  const app = APPS.find((known) => known.id === id);
  if (app === undefined) throw new Error(`${id} is not in the catalog`);
  return app;
}

function defaultEditorOf(rows: readonly Row[]): string {
  const row = rows.find(
    ({ id, hidden }) =>
      isCommand(id) || (appNamed(id).kind === "editor" && !hidden),
  );
  return row?.id ?? FILE_MANAGER.id;
}

function refusals(): Observation {
  return {
    checkpoint: "refused",
    value: [
      "an item of the list appears twice",
      "a custom command cannot take the id of an app",
      "an app of the list is not one Verdikt knows",
      "an app of the list is not one Verdikt knows",
    ],
  };
}

function model(history: History): Observation[] {
  return [
    ...statesOf(history).flatMap((state) => {
      const rows = shownRows(state);
      return [
        { checkpoint: "listed", value: rows.map((row) => itemOf(row)) },
        { checkpoint: "kept", value: state.stored.map((row) => entryOf(row)) },
        { checkpoint: "default editor", value: defaultEditorOf(rows) },
        {
          checkpoint: "targets",
          value: ["zed", "nothing", ...COMMANDS].map((id) =>
            id === "zed" || state.stored.some((row) => row.id === id)
              ? id
              : null,
          ),
        },
      ];
    }),
    refusals(),
  ];
}

function editedItems(
  items: readonly OpenInItem[],
  action: Action,
): OpenInItem[] | null {
  const rows = edited(
    items.map((item) => ({
      id: item.id,
      hidden: item.kind !== "command" && item.hidden,
    })),
    action,
  );
  return rows === null ? null : rows.map((row) => itemOf(row));
}

function messageOf(run: () => unknown): string {
  try {
    run();
    return "taken";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

type Saves = (
  items: readonly OpenInItem[],
  stored: readonly OpenInEntry[],
) => OpenInEntry[];

const service = new OpenInListDomainService(CATALOG);

function driverWith(saves: Saves): Driver<History> {
  return ({ actions }, observe) => {
    let installed = START.installed;
    let works = true;
    let stored: OpenInEntry[] = [];
    const list = (): OpenInItem[] =>
      service.merge(stored, works ? installed : null);
    const observeList = (): void => {
      const items = list();
      observe("listed", items);
      observe("kept", stored);
      observe("default editor", service.defaultEditor(items).id);
      observe(
        "targets",
        ["zed", "nothing", ...COMMANDS].map(
          (id) => service.targetOf(stored, id)?.id ?? null,
        ),
      );
    };
    observeList();
    for (const action of actions) {
      if (action.kind === "install") installed = [...installed, action.id];
      else if (action.kind === "uninstall") {
        installed = installed.filter((id) => id !== action.id);
      } else if (action.kind === "detection") works = action.works;
      const items = editedItems(list(), action);
      if (items !== null) stored = saves(items, stored);
      observeList();
    }
    const zed = itemOf({ id: "zed", hidden: false });
    const tmux = itemOf({ id: "tmux", hidden: false });
    const refused: OpenInItem[][] = [
      [zed, zed],
      [{ ...tmux, id: "zed" }],
      [{ id: "emacs", kind: "editor", name: "Emacs", hidden: false }],
      [{ id: "zed", kind: "terminal", name: "Zed", hidden: false }],
    ];
    observe(
      "refused",
      refused.map((items) => messageOf(() => saves(items, []))),
    );
  };
}

const ORACLE: Oracle<History> = {
  name: "open in list",
  owns: [
    "packages/core/src/modules/open-in/domain/services/open-in-list/open-in-list.domain-service.ts",
  ],
  laws: [
    {
      id: "saved-order-then-new-apps",
      statement:
        "the list is what the user saved, without the apps this device lacks, then the detected apps it does not hold, editors first, then the file manager, then terminals; an app away comes back where it was, with the choice made for it",
      authority:
        'open-in-list.spec "keeps the stored order and choices, then adds the detected apps it lacks", "lists the detected apps in the default order while nothing is stored: editors, Finder, terminals", "keeps the stored apps this device no longer has, where they were", "shows what is stored, plus Finder, when the detection failed"',
    },
    {
      id: "the-first-visible-editor-opens-files",
      statement:
        "the default editor is the first editor or custom command that is not hidden, or the file manager when there is none",
      authority:
        'open-in GLOSSARY "Default editor": "The first editor or custom command of the list that is not hidden, or the file manager"',
    },
    {
      id: "only-known-items",
      statement:
        "an item opens when it is an app of the catalog or a command of the saved list, and a list that names an item twice, an app outside the catalog or a command with an app's id is refused",
      authority:
        'open-in GLOSSARY "Catalog": "The apps Verdikt knows how to open on a platform, each named once"; open-in-list.spec "finds an app of the catalog by its id, hidden or not, without asking what this device has", "finds a custom command in the stored list", "finds nothing for an id that is neither"',
    },
  ],
  limits:
    "A catalog of four apps and two commands. Where an app that is away goes when the list around it changes is read as its place in the saved list, counted from the start.",
  checkpoints: {
    listed: "saved-order-then-new-apps",
    kept: "saved-order-then-new-apps",
    "default editor": "the-first-visible-editor-opens-files",
    targets: "only-known-items",
    refused: "only-known-items",
  },
  histories: fc.record({
    actions: fc.array(fc.constantFrom(...EVERY_ACTION), { maxLength: 14 }),
  }),
  constructed: {
    "an editor hidden, away, then back": {
      actions: [
        { kind: "install", id: "zed" },
        { kind: "toggle", id: "zed" },
        { kind: "uninstall", id: "zed" },
        { kind: "add command", id: "tmux" },
        { kind: "move first", id: "tmux" },
        { kind: "install", id: "zed" },
        { kind: "detection", works: false },
        { kind: "remove command", id: "tmux" },
      ],
    },
  },
  model,
  driver: driverWith((items, stored) => service.toStored(items, stored)),
  reach: {
    states: ["nothing saved", "saved", "an app away", "detection failed"],
    classify: (history) =>
      statesOf(history).flatMap((state) => [
        state.stored.length === 0 ? "nothing saved" : "saved",
        ...(state.works ? [] : ["detection failed"]),
        ...(state.works &&
        state.stored.some(
          ({ id }) => !isCommand(id) && !state.installed.includes(id),
        )
          ? ["an app away"]
          : []),
      ]),
  },
  calibrations: [
    {
      name: "a list that forgets the apps away",
      laws: ["saved-order-then-new-apps"],
      driver: driverWith((items) => service.toStored(items, [])),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, null, Action>(ORACLE, {
  starts: { "nothing saved": null },
  actions: Object.fromEntries(
    EVERY_ACTION.map((action) => [JSON.stringify(action), action]),
  ),
  history: ({ actions }) => ({ actions }),
  admissible: null,
  state: {
    model: (history) => {
      const { installed, works, stored } = statesOf(history).at(-1) ?? START;
      return { installed: installed.toSorted(), works, stored };
    },
    observed: (trace) => trace.slice(-5).map(({ value }) => value),
  },
});
