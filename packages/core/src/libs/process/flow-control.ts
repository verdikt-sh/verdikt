export const FLOW_LIMITS = {
  inFlightPerTerminal: 131_072,
  inFlightTotal: 8_388_608,
  pauseAbove: 100_000,
  resumeBelow: 5_000,
} as const;

export type ProducerChange = "pause" | "resume" | null;

export interface FlowStep<K> {
  key: K;
  chunk: string;
  producer: ProducerChange;
  drained: boolean;
  released: boolean;
}

interface TerminalFlow {
  sent: number;
  acknowledged: number;
  pending: string[];
  head: number;
  pendingChars: number;
  screenChars: number;
  visible: boolean;
  paused: boolean;
  finished: boolean;
  drained: boolean;
  portOpen: boolean;
}

const HIGH_SURROGATE_FIRST = 0xd8_00;
const HIGH_SURROGATE_LAST = 0xdb_ff;
const COMPACT_AFTER = 1024;

function isHighSurrogate(code: number): boolean {
  return code >= HIGH_SURROGATE_FIRST && code <= HIGH_SURROGATE_LAST;
}

function takeChars(flow: TerminalFlow, count: number): string {
  const taken: string[] = [];
  let left = count;
  while (left > 0 && flow.head < flow.pending.length) {
    const text = flow.pending[flow.head] ?? "";
    const reach = Math.min(text.length, left);
    const followed = reach < text.length || flow.head + 1 < flow.pending.length;
    const end =
      reach === left && followed && isHighSurrogate(text.charCodeAt(reach - 1))
        ? reach - 1
        : reach;
    if (end === text.length) {
      taken.push(text);
      flow.head += 1;
      left -= end;
      continue;
    }
    if (end > 0) {
      taken.push(text.slice(0, end));
      flow.pending[flow.head] = text.slice(end);
    }
    break;
  }
  if (flow.head === flow.pending.length) {
    flow.pending.length = 0;
    flow.head = 0;
  } else if (flow.head > COMPACT_AFTER && flow.head * 2 > flow.pending.length) {
    flow.pending.splice(0, flow.head);
    flow.head = 0;
  }
  const chunk = taken.join("");
  flow.pendingChars -= chunk.length;
  return chunk;
}

function effective<K>(steps: FlowStep<K>[]): FlowStep<K>[] {
  return steps.filter(
    (step) =>
      step.chunk !== "" ||
      step.producer !== null ||
      step.drained ||
      step.released,
  );
}

export class FlowControl<K> {
  private readonly flows = new Map<K, TerminalFlow>();
  private inFlight = 0;
  private wakeFrom = 0;

  public open(key: K): void {
    this.flows.set(key, {
      sent: 0,
      acknowledged: 0,
      pending: [],
      head: 0,
      pendingChars: 0,
      screenChars: 0,
      visible: true,
      paused: false,
      finished: false,
      drained: false,
      portOpen: true,
    });
  }

  public enqueue(key: K, text: string): FlowStep<K>[] {
    const flow = this.flows.get(key);
    if (flow === undefined || flow.finished || text === "") {
      return [];
    }
    if (flow.visible && flow.portOpen) {
      flow.pending.push(text);
      flow.pendingChars += text.length;
    }
    return effective([this.step(key, flow)]);
  }

  public screenWaiting(key: K, waitingChars: number): FlowStep<K>[] {
    const flow = this.flows.get(key);
    if (flow === undefined) {
      return [];
    }
    flow.screenChars = waitingChars;
    return effective([this.step(key, flow)]);
  }

  public isPaused(key: K): boolean {
    return this.flows.get(key)?.paused ?? false;
  }

  public hide(key: K): FlowStep<K>[] {
    return this.restart(key, false);
  }

  public show(key: K): FlowStep<K>[] {
    return this.restart(key, true);
  }

  public acknowledge(key: K, readChars: number): FlowStep<K>[] {
    const flow = this.flows.get(key);
    if (flow === undefined || !flow.portOpen) {
      return [];
    }
    const acknowledged = Math.min(
      flow.sent,
      Math.max(flow.acknowledged, readChars),
    );
    const freed = acknowledged - flow.acknowledged;
    if (freed === 0) {
      return [];
    }
    flow.acknowledged = acknowledged;
    this.inFlight -= freed;
    return effective([...this.wakeOthers(key), this.step(key, flow)]);
  }

  public finish(key: K): FlowStep<K>[] {
    const flow = this.flows.get(key);
    if (flow === undefined || flow.finished) {
      return [];
    }
    flow.finished = true;
    if (!flow.portOpen) {
      this.flows.delete(key);
      return [];
    }
    return effective([this.step(key, flow)]);
  }

  public portClosed(key: K): FlowStep<K>[] {
    const flow = this.flows.get(key);
    if (flow === undefined || !flow.portOpen) {
      return [];
    }
    flow.portOpen = false;
    this.dropWaiting(flow);
    if (flow.finished) {
      this.flows.delete(key);
      return effective(this.wakeOthers(key));
    }
    return effective([...this.wakeOthers(key), this.step(key, flow)]);
  }

  public attach(key: K): FlowStep<K>[] {
    const flow = this.flows.get(key);
    if (flow === undefined) {
      return [];
    }
    this.dropWaiting(flow);
    flow.portOpen = true;
    flow.sent = 0;
    flow.acknowledged = 0;
    return effective([...this.wakeOthers(key), this.step(key, flow)]);
  }

  private restart(key: K, visible: boolean): FlowStep<K>[] {
    const flow = this.flows.get(key);
    if (flow === undefined) {
      return [];
    }
    flow.visible = visible;
    this.dropWaiting(flow);
    return effective([...this.wakeOthers(key), this.step(key, flow)]);
  }

  private dropWaiting(flow: TerminalFlow): void {
    flow.pending.length = 0;
    flow.head = 0;
    flow.pendingChars = 0;
    this.inFlight -= flow.sent - flow.acknowledged;
    flow.acknowledged = flow.sent;
  }

  private wakeOthers(key: K): FlowStep<K>[] {
    const flows = [...this.flows];
    const steps: FlowStep<K>[] = [];
    let next = this.wakeFrom;
    for (let offset = 0; offset < flows.length; offset += 1) {
      const index = (this.wakeFrom + offset) % flows.length;
      const [other, flow] = flows[index] ?? [key, null];
      if (other !== key && flow !== null && flow.pendingChars > 0) {
        const woken = this.step(other, flow);
        steps.push(woken);
        if (woken.chunk !== "") {
          next = index + 1;
        }
      }
    }
    this.wakeFrom = next;
    return steps;
  }

  private step(key: K, flow: TerminalFlow): FlowStep<K> {
    const chunk = flow.portOpen && flow.visible ? this.send(flow) : "";
    const waiting = Math.max(flow.pendingChars, flow.screenChars);
    let producer: ProducerChange = null;
    if (!flow.finished) {
      if (!flow.paused && waiting > FLOW_LIMITS.pauseAbove) {
        flow.paused = true;
        producer = "pause";
      } else if (flow.paused && waiting < FLOW_LIMITS.resumeBelow) {
        flow.paused = false;
        producer = "resume";
      }
    }
    const drained = flow.finished && !flow.drained && flow.pendingChars === 0;
    flow.drained ||= drained;
    const released =
      flow.drained && flow.visible && flow.acknowledged === flow.sent;
    if (released) {
      this.flows.delete(key);
    }
    return { key, chunk, producer, drained, released };
  }

  private send(flow: TerminalFlow): string {
    if (flow.pendingChars === 0) {
      return "";
    }
    const sendable = Math.min(
      FLOW_LIMITS.inFlightPerTerminal - (flow.sent - flow.acknowledged),
      FLOW_LIMITS.inFlightTotal - this.inFlight,
    );
    if (sendable <= 0) {
      return "";
    }
    const chunk = takeChars(flow, sendable);
    flow.sent += chunk.length;
    this.inFlight += chunk.length;
    return chunk;
  }
}
