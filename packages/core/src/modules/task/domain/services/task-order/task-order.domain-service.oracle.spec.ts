import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { TaskOrderDomainService } from "@repo/core/modules/task/domain/services/task-order/task-order.domain-service";
import {
  type Driver,
  type Law,
  type Observation,
  type Observe,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type Action =
  | { kind: "add" }
  | { kind: "flip"; task: number }
  | { kind: "move"; task: number; before: number | null }
  | { kind: "alternate"; times: number };

interface History {
  pins: boolean[];
  actions: Action[];
}

interface Placed {
  id: string;
  pinned: boolean;
  position: number;
}

interface Move {
  moved: Placed;
  before: Placed | null;
}

const LAWS: Law[] = [
  {
    id: "adds-on-top",
    statement: "a new task lands above every task, of either section",
    authority: 'ADR-0064: "a new task still lands above every task"',
  },
  {
    id: "moves-one-task-inside-its-section",
    statement:
      "a move puts the task right before the one it names, or last, in its own section, and is refused for a task of the other section",
    authority:
      'ADR-0064: "A move inside a section therefore places a task between the nearest tasks of its own section on each side"; task-order spec "refuses to move a task into the other section"',
  },
  {
    id: "leaves-the-others-in-order",
    statement:
      "a move never changes the order of the other tasks, across both sections, and never leaves the moved task at the position of another of its section, however many moves came before",
    authority:
      'ADR-0064: "The positions form one order across both sections"; task-order spec "numbers the whole list again when no number is left between two neighbours"',
  },
  {
    id: "writes-as-little-as-it-can",
    statement:
      "a move writes the moved task alone, unless no number is left between its neighbours",
    authority:
      'task-order spec "writes only the moved task, halfway between its new neighbours", "numbers the whole list again when no number is left between two neighbours"',
  },
];

const LIMITS =
  "Where a moved task lands among the tasks of the other section is decided by no source, so it is not observed. So it may take the position of one of them: the list then reads the two by id, as the repository does.";

const ALTERNATIONS = 120;
const pick = fc.nat(20);

const histories: fc.Arbitrary<History> = fc.record({
  pins: fc.array(fc.boolean(), { minLength: 1, maxLength: 6 }),
  actions: fc.array(
    fc.oneof(
      { weight: 1, arbitrary: fc.constant({ kind: "add" as const }) },
      {
        weight: 2,
        arbitrary: fc.record({
          kind: fc.constant("flip" as const),
          task: pick,
        }),
      },
      {
        weight: 6,
        arbitrary: fc.record({
          kind: fc.constant("move" as const),
          task: pick,
          before: fc.option(pick, { freq: 5 }),
        }),
      },
      {
        weight: 1,
        arbitrary: fc.record({
          kind: fc.constant("alternate" as const),
          times: fc.integer({ min: 1, max: ALTERNATIONS }),
        }),
      },
    ),
    { maxLength: 25 },
  ),
});

interface Board {
  size: () => number;
  add: () => void;
  flip: (index: number) => void;
  move: (index: number, before: number | null) => void;
}

function play({ pins, actions }: History, board: Board): void {
  for (const pinned of pins) {
    board.add();
    if (pinned) board.flip(board.size() - 1);
  }
  for (const action of actions) {
    const size = board.size();
    if (action.kind === "add") {
      board.add();
    } else if (action.kind === "flip") {
      board.flip(action.task % size);
    } else if (action.kind === "move") {
      board.move(
        action.task % size,
        action.before === null ? null : action.before % size,
      );
    } else if (size > 2) {
      for (let time = 0; time < action.times; time += 1) {
        board.move(time % 2, 2);
      }
    }
  }
}

interface Simulation {
  observations: Observation[];
  states: string[];
}

function askedFor(index: number, before: number | null): string {
  if (before === null) return "moved last";
  return before === index ? "moved before itself" : "moved before another";
}

function simulate(history: History): Simulation {
  const pinned: boolean[] = [];
  const observations: Observation[] = [];
  const states: string[] = [];
  play(history, {
    size: () => pinned.length,
    add: () => {
      pinned.push(false);
      observations.push({ checkpoint: "add", value: "on top" });
    },
    flip: (index) => {
      pinned[index] = pinned[index] !== true;
    },
    move: (index, before) => {
      if (before !== null && pinned[before] !== pinned[index]) {
        states.push("refused across sections");
        observations.push({ checkpoint: "move", value: "refused" });
        return;
      }
      states.push(askedFor(index, before));
      observations.push(
        { checkpoint: "move", value: "where asked" },
        { checkpoint: "others", value: { kept: true, apart: true } },
        { checkpoint: "written", value: "as little as it can" },
      );
    },
  });
  return { observations, states };
}

function ordered(tasks: readonly Placed[]): Placed[] {
  return tasks.toSorted(
    (left, right) =>
      left.position - right.position || (left.id < right.id ? -1 : 1),
  );
}

function orderOf(tasks: readonly Placed[], except: Placed): string {
  return ordered(tasks)
    .filter(({ id }) => id !== except.id)
    .map(({ id }) => id)
    .join();
}

function roomFor(tasks: readonly Placed[], { moved, before }: Move): boolean {
  const section = ordered(tasks).filter(
    ({ pinned }) => pinned === moved.pinned,
  );
  const others = section.filter((task) => task !== moved);
  const at =
    before === moved
      ? section.indexOf(moved)
      : others.findIndex((task) => task === before);
  const [previous, next] = [others[at - 1], others[at]];
  if (previous === undefined || next === undefined) return true;
  const middle = (previous.position + next.position) / 2;
  return middle > previous.position && middle < next.position;
}

function landing(tasks: readonly Placed[], { moved, before }: Move): string {
  const section = ordered(tasks).filter(
    ({ pinned }) => pinned === moved.pinned,
  );
  const next = section[section.indexOf(moved) + 1];
  return before === moved || next?.id === before?.id
    ? "where asked"
    : `before ${next?.id ?? "none"}`;
}

type Positions = TaskOrderDomainService["positions"];

interface RealInput {
  tasks: Placed[];
  positions: Positions;
  observe: Observe;
  numberedAgain: () => void;
}

function realBoard({
  tasks,
  positions,
  observe,
  numberedAgain,
}: RealInput): Board {
  const order = new TaskOrderDomainService();
  const at = (index: number): Placed => {
    const task = tasks[index];
    if (task === undefined) throw new Error("no such task");
    return task;
  };
  const written = ({ moved, before }: Move): Map<string, number> | null => {
    try {
      return positions(ordered(tasks), {
        taskId: moved.id,
        beforeTaskId: before?.id ?? null,
      });
    } catch (error) {
      if (error instanceof ArgumentInvalidException) return null;
      throw error;
    }
  };
  return {
    size: () => tasks.length,
    add: () => {
      const added = {
        id: `task-${String(tasks.length)}`,
        pinned: false,
        position: order.top(tasks),
      };
      tasks.push(added);
      observe("add", ordered(tasks)[0] === added ? "on top" : "below");
    },
    flip: (index) => {
      at(index).pinned = !at(index).pinned;
    },
    move: (index, beforeIndex) => {
      const move = {
        moved: at(index),
        before: beforeIndex === null ? null : at(beforeIndex),
      };
      const others = orderOf(tasks, move.moved);
      const room = roomFor(tasks, move);
      const places = written(move);
      if (places === null) {
        observe("move", "refused");
        return;
      }
      if (!room) numberedAgain();
      for (const task of tasks) {
        task.position = places.get(task.id) ?? task.position;
      }
      observe("move", landing(tasks, move));
      observe("others", {
        kept: orderOf(tasks, move.moved) === others,
        apart: !tasks.some(
          (task) =>
            task !== move.moved &&
            task.pinned === move.moved.pinned &&
            task.position === move.moved.position,
        ),
      });
      const alone = [...places.keys()].every((id) => id === move.moved.id);
      observe("written", alone || !room ? "as little as it can" : "too much");
    },
  };
}

function driverWith(positions: Positions): Driver<History> {
  return (history, observe) => {
    play(
      history,
      realBoard({
        tasks: [],
        positions,
        observe,
        numberedAgain: () => undefined,
      }),
    );
  };
}

const POSITIONS: Positions = (tasks, move) =>
  new TaskOrderDomainService().positions(tasks, move);

const neverNumbersAgain: Positions = (tasks, move) => {
  const places = POSITIONS(tasks, move);
  const place = places.get(move.taskId);
  return places.size > 1 && place !== undefined
    ? new Map([[move.taskId, place]])
    : places;
};

const alwaysNumbersAgain: Positions = (tasks, move) => {
  const places = POSITIONS(tasks, move);
  const moved = tasks.map((task) => ({
    ...task,
    position: places.get(task.id) ?? task.position,
  }));
  return new Map(ordered(moved).map(({ id }, place) => [id, place]));
};

function classify(history: History): string[] {
  const { states } = simulate(history);
  play(
    history,
    realBoard({
      tasks: [],
      positions: POSITIONS,
      observe: () => undefined,
      numberedAgain: () => states.push("numbered again"),
    }),
  );
  return states;
}

const ORACLE: Oracle<History> = {
  name: "task order",
  owns: [
    "packages/core/src/modules/task/domain/services/task-order/task-order.domain-service.ts",
  ],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    add: "adds-on-top",
    move: "moves-one-task-inside-its-section",
    others: "leaves-the-others-in-order",
    written: "writes-as-little-as-it-can",
  },
  histories,
  constructed: {
    "two tasks put in turn before a third until no number is left": {
      pins: [false, false, false, true, false],
      actions: [
        { kind: "alternate", times: ALTERNATIONS },
        { kind: "add" },
        { kind: "move", task: 5, before: 2 },
        { kind: "move", task: 2, before: 2 },
      ],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith(POSITIONS),
  reach: {
    states: [
      "moved before another",
      "moved before itself",
      "moved last",
      "refused across sections",
      "numbered again",
    ],
    classify,
  },
  calibrations: [
    {
      name: "an order that never numbers the list again",
      laws: ["leaves-the-others-in-order", "moves-one-task-inside-its-section"],
      driver: driverWith(neverNumbersAgain),
    },
    {
      name: "an order that numbers the list at every move",
      laws: ["writes-as-little-as-it-can"],
      driver: driverWith(alwaysNumbersAgain),
    },
  ],
};

oracleSuite(ORACLE);

function placedAfter(history: History): Placed[] {
  const tasks: Placed[] = [];
  play(
    history,
    realBoard({
      tasks,
      positions: POSITIONS,
      observe: () => undefined,
      numberedAgain: () => undefined,
    }),
  );
  return tasks;
}

exhaustiveSuite<History, boolean[], Action>(ORACLE, {
  starts: {
    "one task": [false],
    "three tasks": [false, false, false],
    "two pinned tasks and three others": [true, false, true, false, false],
  },
  actions: {
    add: { kind: "add" },
    "pin or unpin the first": { kind: "flip", task: 0 },
    "pin or unpin the third": { kind: "flip", task: 2 },
    "move the first before the third": { kind: "move", task: 0, before: 2 },
    "move the second before the third": { kind: "move", task: 1, before: 2 },
    "move the third before the first": { kind: "move", task: 2, before: 0 },
    "move the fourth before the second": { kind: "move", task: 3, before: 1 },
    "move the second before itself": { kind: "move", task: 1, before: 1 },
    "move the first last": { kind: "move", task: 0, before: null },
    "move the second last": { kind: "move", task: 1, before: null },
    "move two in turn": { kind: "alternate", times: 2 },
    "move two in turn until no number is left": {
      kind: "alternate",
      times: ALTERNATIONS,
    },
  },
  history: ({ start, actions }) => ({ pins: start, actions: [...actions] }),
  admissible: null,
  state: {
    model: (history) => placedAfter(history),
    observed: (trace) => trace.at(-1)?.value,
  },
});
