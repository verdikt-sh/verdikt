import {
  FLOW_LIMITS,
  FlowControl,
  type FlowStep,
} from "@repo/core/libs/process/flow-control";
import { describe, expect, it } from "vitest";

const SMILE = "\u{1F600}";
const HIGH = "\uD83D";
const LOW = "\uDE00";
const WINDOW = FLOW_LIMITS.inFlightPerTerminal;
const TERMINALS_IN_THE_TOTAL = 64;

function sentIn(steps: FlowStep<string>[], key: string): string {
  return steps
    .filter((each) => each.key === key)
    .map((each) => each.chunk)
    .join("");
}

function step(
  key: string,
  change: Partial<Omit<FlowStep<string>, "key">> = {},
): FlowStep<string> {
  return {
    key,
    chunk: "",
    producer: null,
    drained: false,
    released: false,
    ...change,
  };
}

function opened(...keys: string[]): FlowControl<string> {
  const flows = new FlowControl<string>();
  for (const key of keys) {
    flows.open(key);
  }
  return flows;
}

function fillTheTotal(flows: FlowControl<string>): string[] {
  const keys = Array.from(
    { length: TERMINALS_IN_THE_TOTAL },
    (_, index) => `full-${String(index)}`,
  );
  for (const key of keys) {
    flows.open(key);
    flows.enqueue(key, "a".repeat(WINDOW));
  }
  return keys;
}

describe("FlowControl sending output", () => {
  it("sends output at once while the window is open", () => {
    const flows = opened("t");

    expect(flows.enqueue("t", "hello")).toEqual([
      {
        key: "t",
        chunk: "hello",
        producer: null,
        drained: false,
        released: false,
      },
    ]);
  });

  it("sends at most 131,072 chars the page has not acknowledged", () => {
    const flows = opened("t");

    expect(sentIn(flows.enqueue("t", "a".repeat(WINDOW + 10)), "t")).toBe(
      "a".repeat(WINDOW),
    );
    expect(flows.enqueue("t", "late")).toEqual([]);
  });

  it("sends what waited, in order, as the page acknowledges", () => {
    const flows = opened("t");
    flows.enqueue("t", "a".repeat(WINDOW));
    flows.enqueue("t", "bc");
    flows.enqueue("t", "de");

    expect(sentIn(flows.acknowledge("t", 3), "t")).toBe("bcd");
    expect(sentIn(flows.acknowledge("t", 4), "t")).toBe("e");
  });

  it("never moves the acknowledgement back", () => {
    const flows = opened("t");
    flows.enqueue("t", "a".repeat(WINDOW));
    flows.enqueue("t", "b".repeat(10));
    flows.acknowledge("t", 6);

    expect(flows.acknowledge("t", 3)).toEqual([]);
    expect(flows.acknowledge("t", 6)).toEqual([]);
    expect(sentIn(flows.acknowledge("t", 8), "t")).toBe("bb");
  });

  it("never counts more acknowledged than was sent", () => {
    const flows = opened("t");
    flows.enqueue("t", "a".repeat(WINDOW + 10));

    expect(sentIn(flows.acknowledge("t", 10 * WINDOW), "t")).toBe(
      "a".repeat(10),
    );
    expect(sentIn(flows.enqueue("t", "c".repeat(2 * WINDOW)), "t")).toBe(
      "c".repeat(WINDOW - 10),
    );
  });

  it("ignores a terminal it does not know", () => {
    const flows = opened();

    expect(flows.enqueue("ghost", "x")).toEqual([]);
    expect(flows.acknowledge("ghost", 1)).toEqual([]);
    expect(flows.finish("ghost")).toEqual([]);
    expect(flows.portClosed("ghost")).toEqual([]);
  });
});

function waitingBehindAFullWindow(...texts: string[]): FlowControl<string> {
  const flows = opened("t");
  flows.enqueue("t", "a".repeat(WINDOW));
  for (const text of texts) {
    flows.enqueue("t", text);
  }
  return flows;
}

describe("FlowControl keeping surrogate pairs whole", () => {
  it("stops before a pair that the window would cut inside one string", () => {
    expect(
      sentIn(waitingBehindAFullWindow(`ab${SMILE}cd`).acknowledge("t", 3), "t"),
    ).toBe("ab");
    expect(
      sentIn(waitingBehindAFullWindow(`ab${SMILE}cd`).acknowledge("t", 4), "t"),
    ).toBe(`ab${SMILE}`);
  });

  it("stops before a pair split across two pending strings", () => {
    const flows = waitingBehindAFullWindow(`ab${HIGH}`, `${LOW}cd`);

    expect(sentIn(flows.acknowledge("t", 3), "t")).toBe("ab");
    expect(sentIn(flows.acknowledge("t", 6), "t")).toBe(`${SMILE}cd`);
  });

  it("sends a lone high surrogate that nothing follows", () => {
    const flows = opened("t");

    expect(sentIn(flows.enqueue("t", `ab${HIGH}`), "t")).toBe(`ab${HIGH}`);
  });

  it("sends a lone high surrogate that ends the window exactly, when nothing follows", () => {
    const text = `${"a".repeat(WINDOW - 1)}${HIGH}`;

    expect(sentIn(opened("t").enqueue("t", text), "t")).toBe(text);
  });

  it("sends nothing while the window holds only half a pair", () => {
    const flows = opened("t");
    flows.enqueue("t", "a".repeat(WINDOW - 1));

    expect(flows.enqueue("t", SMILE)).toEqual([]);
    expect(sentIn(flows.acknowledge("t", 1), "t")).toBe(SMILE);
  });

  it("keeps the order of many small pieces sent across many acknowledgements", () => {
    const flows = waitingBehindAFullWindow(
      ...Array.from({ length: 3000 }, (_, index) => String(index % 10)),
    );
    let sent = "";
    for (let read = 1000; read <= 3000; read += 1000) {
      sent += sentIn(flows.acknowledge("t", read), "t");
    }

    expect(sent).toBe("0123456789".repeat(300));
  });

  it("neither loses nor repeats a piece of a long queue it reads part of", () => {
    const numbers = Array.from({ length: 5000 }, (_, index) =>
      String.fromCodePoint(0x4e_00 + index),
    );
    const flows = waitingBehindAFullWindow(...numbers);
    let sent = "";
    for (let read = 700; read <= 4900; read += 700) {
      sent += sentIn(flows.acknowledge("t", read), "t");
    }
    flows.enqueue("t", "last");
    sent += sentIn(flows.acknowledge("t", 7000), "t");

    expect(sent).toBe(`${numbers.join("")}last`);
  });
});

describe("FlowControl pausing the producer", () => {
  it("pauses once more than 100,000 chars wait, and resumes only under 5,000", () => {
    expect(FLOW_LIMITS.pauseAbove).toBe(100_000);
    expect(FLOW_LIMITS.resumeBelow).toBe(5_000);
    const flows = opened("t");
    flows.enqueue("t", "a".repeat(WINDOW));

    expect(flows.enqueue("t", "b".repeat(100_000))).toEqual([]);
    expect(flows.enqueue("t", "c")).toEqual([step("t", { producer: "pause" })]);
    const stillWaiting = flows.acknowledge("t", 100_001 - 5_000);
    expect(stillWaiting.map((each) => each.producer)).toEqual([null]);
    expect(flows.acknowledge("t", 100_001 - 4_999)).toEqual([
      step("t", { chunk: "b", producer: "resume" }),
    ]);
  });
});

describe("FlowControl sharing 8,388,608 chars between its terminals", () => {
  it("holds a terminal back once all of them have 8,388,608 chars in flight", () => {
    expect(FLOW_LIMITS.inFlightTotal).toBe(8_388_608);
    const flows = opened();
    const [first] = fillTheTotal(flows);
    flows.open("last");

    expect(flows.enqueue("last", "waits")).toEqual([]);
    expect(flows.acknowledge(first ?? "", 2)).toEqual([
      step("last", { chunk: "wa" }),
    ]);
  });

  it("lets a terminal send its whole window while 63 others never acknowledge", () => {
    const flows = opened();
    for (let index = 0; index < TERMINALS_IN_THE_TOTAL - 1; index += 1) {
      const silent = `silent-${String(index)}`;
      flows.open(silent);
      flows.enqueue(silent, "a".repeat(WINDOW * 2));
    }
    flows.open("live");

    expect(sentIn(flows.enqueue("live", "b".repeat(WINDOW)), "live")).toBe(
      "b".repeat(WINDOW),
    );
  });

  it("gives freed room to a waiting terminal before the one that acknowledged takes it back", () => {
    const flows = opened();
    const [first] = fillTheTotal(flows);
    flows.enqueue(first ?? "", "mine");
    flows.open("last");
    flows.enqueue("last", "waits");

    expect(flows.acknowledge(first ?? "", 2)).toEqual([
      step("last", { chunk: "wa" }),
    ]);
  });

  it("takes turns between the terminals that wait", () => {
    const flows = opened();
    const [first, second] = fillTheTotal(flows);
    flows.open("one");
    flows.enqueue("one", "1111");
    flows.open("two");
    flows.enqueue("two", "2222");

    expect(flows.acknowledge(first ?? "", 1)).toEqual([
      step("one", { chunk: "1" }),
    ]);
    expect(flows.acknowledge(second ?? "", 1)).toEqual([
      step("two", { chunk: "2" }),
    ]);
    expect(flows.acknowledge(first ?? "", 2)).toEqual([
      step("one", { chunk: "1" }),
    ]);
  });

  it("passes freed room on from a terminal that drains to the next one waiting", () => {
    const flows = opened();
    const [first] = fillTheTotal(flows);
    flows.finish(first ?? "");
    flows.open("ending");
    flows.enqueue("ending", "bye");
    flows.finish("ending");
    flows.open("last");
    flows.enqueue("last", "waits");

    expect(flows.acknowledge(first ?? "", WINDOW)).toEqual([
      step("ending", { chunk: "bye", drained: true }),
      step("last", { chunk: "waits" }),
      step(first ?? "", { released: true }),
    ]);
  });

  it("frees the share of an ended terminal only once the page acknowledged it", () => {
    const flows = opened();
    const [first] = fillTheTotal(flows);
    flows.open("last");
    flows.enqueue("last", "x".repeat(10));

    expect(flows.finish(first ?? "")).toEqual([
      step(first ?? "", { drained: true }),
    ]);
    expect(flows.acknowledge(first ?? "", 4)).toEqual([
      step("last", { chunk: "xxxx" }),
    ]);
    expect(flows.acknowledge(first ?? "", WINDOW)).toEqual([
      step("last", { chunk: "xxxxxx" }),
      step(first ?? "", { released: true }),
    ]);
    expect(flows.acknowledge(first ?? "", WINDOW + 1)).toEqual([]);
  });

  it("frees the share of an ended terminal whose page port closes before acknowledging", () => {
    const flows = opened();
    const [first] = fillTheTotal(flows);
    flows.finish(first ?? "");
    flows.open("last");
    flows.enqueue("last", "waits");

    expect(flows.portClosed(first ?? "")).toEqual([
      step("last", { chunk: "waits" }),
    ]);
  });

  it("frees a closed port's share, drops what waited, and resumes its producer", () => {
    const flows = opened();
    const [first] = fillTheTotal(flows);
    flows.enqueue(first ?? "", "z".repeat(FLOW_LIMITS.pauseAbove + 1));
    flows.open("last");
    flows.enqueue("last", "waits");

    expect(flows.portClosed(first ?? "")).toEqual([
      step("last", { chunk: "waits" }),
      step(first ?? "", { producer: "resume" }),
    ]);
    expect(flows.acknowledge(first ?? "", WINDOW)).toEqual([]);
    expect(flows.portClosed(first ?? "")).toEqual([]);
  });

  it("holds nothing for a closed port, and pauses its producer only for the screen", () => {
    const flows = opened("t");
    flows.portClosed("t");

    expect(
      flows.enqueue("t", "a".repeat(WINDOW + FLOW_LIMITS.pauseAbove + 1)),
    ).toEqual([]);
    expect(flows.screenWaiting("t", FLOW_LIMITS.pauseAbove + 1)).toEqual([
      step("t", { producer: "pause" }),
    ]);
  });
});

describe("FlowControl for a port attached again", () => {
  it("counts acknowledgements from zero on the new port", () => {
    const flows = opened("t");
    flows.enqueue("t", "a".repeat(WINDOW));
    flows.acknowledge("t", 10);
    flows.portClosed("t");

    expect(flows.attach("t")).toEqual([]);
    expect(sentIn(flows.enqueue("t", "b".repeat(WINDOW + 1)), "t")).toBe(
      "b".repeat(WINDOW),
    );
    expect(flows.acknowledge("t", 1)).toEqual([step("t", { chunk: "b" })]);
  });

  it("frees the share the old port still held when the new one comes first", () => {
    const flows = opened();
    const [first] = fillTheTotal(flows);
    flows.open("last");
    flows.enqueue("last", "waits");

    expect(flows.attach(first ?? "")).toEqual([
      step("last", { chunk: "waits" }),
    ]);
  });

  it("ignores a terminal it does not know or that ended with its port closed", () => {
    const flows = opened("t");
    flows.portClosed("t");
    flows.finish("t");

    expect(flows.attach("t")).toEqual([]);
    expect(flows.attach("unknown")).toEqual([]);
  });
});

describe("FlowControl at the program's end", () => {
  it("is drained at once when nothing waits, and released once the page acknowledged all of it", () => {
    const flows = opened("t");
    flows.enqueue("t", "done");

    expect(flows.finish("t")).toEqual([step("t", { drained: true })]);
    expect(flows.finish("t")).toEqual([]);
    expect(flows.acknowledge("t", 3)).toEqual([]);
    expect(flows.acknowledge("t", 4)).toEqual([step("t", { released: true })]);
  });

  it("is drained and released at once when the page read everything", () => {
    const flows = opened("t");

    expect(flows.finish("t")).toEqual([
      step("t", { drained: true, released: true }),
    ]);
    expect(flows.enqueue("t", "x")).toEqual([]);
  });

  it("keeps sending within the window after the end, and is drained with the last chunk", () => {
    const flows = opened("t");
    flows.enqueue("t", "a".repeat(WINDOW));
    flows.enqueue("t", "b".repeat(FLOW_LIMITS.pauseAbove + 1));

    expect(flows.finish("t")).toEqual([]);
    expect(flows.acknowledge("t", WINDOW)).toEqual([
      step("t", {
        chunk: "b".repeat(FLOW_LIMITS.pauseAbove + 1),
        drained: true,
      }),
    ]);
  });

  it("ignores output that arrives after the end", () => {
    const flows = opened("t", "other");
    flows.enqueue("t", "a".repeat(WINDOW));
    flows.enqueue("t", "b");
    flows.finish("t");

    expect(flows.enqueue("t", "c".repeat(WINDOW))).toEqual([]);
    expect(sentIn(flows.acknowledge("t", WINDOW), "t")).toBe("b");
  });

  it("forgets an ended terminal whose port closed, and frees its share", () => {
    const flows = opened();
    const [first] = fillTheTotal(flows);
    flows.enqueue(first ?? "", "left");
    flows.finish(first ?? "");
    flows.open("last");
    flows.enqueue("last", "waits");

    expect(flows.portClosed(first ?? "")).toEqual([
      step("last", { chunk: "waits" }),
    ]);
    expect(flows.acknowledge(first ?? "", WINDOW)).toEqual([]);
  });

  it("forgets a terminal whose port closed before its program ended", () => {
    const flows = opened("t");
    flows.enqueue("t", "a".repeat(WINDOW + 1));
    flows.portClosed("t");

    expect(flows.finish("t")).toEqual([]);
    expect(flows.enqueue("t", "x")).toEqual([]);
  });
});

describe("FlowControl with a screen that reads the output too", () => {
  it("pauses once more than 100,000 chars wait for the screen alone, and resumes only under 5,000", () => {
    const flows = opened("t");

    expect(flows.screenWaiting("t", FLOW_LIMITS.pauseAbove)).toEqual([]);
    expect(flows.screenWaiting("t", FLOW_LIMITS.pauseAbove + 1)).toEqual([
      step("t", { producer: "pause" }),
    ]);
    expect(flows.screenWaiting("t", FLOW_LIMITS.resumeBelow)).toEqual([]);
    expect(flows.screenWaiting("t", FLOW_LIMITS.resumeBelow - 1)).toEqual([
      step("t", { producer: "resume" }),
    ]);
  });

  it("keeps the producer paused while the page is behind, even once the screen caught up", () => {
    const flows = opened("t");
    flows.enqueue("t", "a".repeat(WINDOW + FLOW_LIMITS.pauseAbove + 1));

    expect(flows.screenWaiting("t", 0)).toEqual([]);
    expect(flows.acknowledge("t", WINDOW)).toEqual([
      step("t", {
        chunk: "a".repeat(FLOW_LIMITS.pauseAbove + 1),
        producer: "resume",
      }),
    ]);
  });
});

describe("FlowControl for a hidden terminal", () => {
  it("sends what is printed once shown again, after a queue it had read part of was dropped", () => {
    const flows = waitingBehindAFullWindow("one", "two", "three");
    flows.acknowledge("t", 6);
    flows.hide("t");
    flows.show("t");

    expect(sentIn(flows.enqueue("t", "a".repeat(WINDOW)), "t")).toHaveLength(
      WINDOW,
    );
    flows.enqueue("t", "four");
    expect(sentIn(flows.acknowledge("t", WINDOW * 2 + 6), "t")).toBe("four");
  });

  it("frees only what the page had not read when a terminal it read part of is hidden", () => {
    const flows = opened();
    const [first] = fillTheTotal(flows);
    flows.acknowledge(first ?? "", WINDOW - 10);
    flows.hide(first ?? "");
    flows.open("next");
    flows.enqueue("next", "b".repeat(WINDOW));
    flows.open("last");

    expect(flows.enqueue("last", "waits")).toEqual([]);
  });

  it("drops what waited, frees the terminal's share for the others, and resumes its producer", () => {
    const flows = opened();
    const [first] = fillTheTotal(flows);
    flows.enqueue(first ?? "", "z".repeat(FLOW_LIMITS.pauseAbove + 1));
    flows.open("last");
    flows.enqueue("last", "waits");

    expect(flows.hide(first ?? "")).toEqual([
      step("last", { chunk: "waits" }),
      step(first ?? "", { producer: "resume" }),
    ]);
  });

  it("sends nothing while hidden, and is paused only by its screen", () => {
    const flows = opened("t");
    flows.hide("t");

    expect(
      flows.enqueue("t", "a".repeat(WINDOW + FLOW_LIMITS.pauseAbove + 1)),
    ).toEqual([]);
    expect(flows.screenWaiting("t", FLOW_LIMITS.pauseAbove + 1)).toEqual([
      step("t", { producer: "pause" }),
    ]);
  });

  it("takes an acknowledgement of what was in flight when hidden as no news", () => {
    const flows = opened("t");
    flows.enqueue("t", "a".repeat(WINDOW));
    flows.hide("t");
    flows.show("t");

    expect(flows.acknowledge("t", WINDOW)).toEqual([]);
    expect(sentIn(flows.enqueue("t", "b".repeat(WINDOW + 1)), "t")).toBe(
      "b".repeat(WINDOW),
    );
  });

  it("sends again from a whole window once shown", () => {
    const flows = opened("t");
    flows.hide("t");
    flows.enqueue("t", "hidden");

    expect(flows.show("t")).toEqual([]);
    expect(flows.enqueue("t", "live")).toEqual([step("t", { chunk: "live" })]);
  });

  it("drops what waited when shown again while visible", () => {
    const flows = opened("t");
    flows.enqueue("t", "a".repeat(WINDOW + 10));

    flows.show("t");

    expect(flows.acknowledge("t", WINDOW)).toEqual([]);
    expect(flows.enqueue("t", "live")).toEqual([step("t", { chunk: "live" })]);
  });

  it("is drained at its end while hidden, and released only once shown", () => {
    const flows = opened("t");
    flows.enqueue("t", "a".repeat(WINDOW + 10));
    flows.hide("t");

    expect(flows.finish("t")).toEqual([step("t", { drained: true })]);
    expect(flows.acknowledge("t", WINDOW)).toEqual([]);
    expect(flows.show("t")).toEqual([step("t", { released: true })]);
  });

  it("ignores a terminal it does not know", () => {
    const flows = opened();

    expect(flows.hide("unknown")).toEqual([]);
    expect(flows.show("unknown")).toEqual([]);
    expect(flows.screenWaiting("unknown", 1)).toEqual([]);
  });
});
