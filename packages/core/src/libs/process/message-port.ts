import type { SupportedMessagePort } from "@orpc/client/message-port";

export {
  onMessagePortClose,
  postMessagePortMessage,
} from "@orpc/client/message-port";

export type MessagePortEnd = SupportedMessagePort & {
  start(): void;
  close(): void;
};

export type PortMessageListener = (data: unknown, ports: unknown[]) => void;

type EventListening = {
  addEventListener(type: "message", listener: (event: unknown) => void): void;
};

type EmitterListening = {
  on(event: "message", listener: (event: unknown) => void): void;
};

function hasMethod(value: object, name: string): boolean {
  return typeof Reflect.get(value, name) === "function";
}

function listensByEvent(port: object): port is EventListening {
  return hasMethod(port, "addEventListener");
}

function listensByEmitter(port: object): port is EmitterListening {
  return hasMethod(port, "on");
}

export function isMessagePortEnd(value: unknown): value is MessagePortEnd {
  return (
    typeof value === "object" &&
    value !== null &&
    (listensByEvent(value) || listensByEmitter(value)) &&
    ["postMessage", "start", "close"].every((name) => hasMethod(value, name))
  );
}

function readEvent(event: unknown): { data: unknown; ports: unknown[] } {
  if (typeof event !== "object" || event === null) {
    return { data: null, ports: [] };
  }
  const ports: unknown = Reflect.get(event, "ports");
  return {
    data: Reflect.get(event, "data"),
    ports: Array.isArray(ports) ? ports : [],
  };
}

export function onPortMessage(
  port: object,
  listener: PortMessageListener,
): void {
  const deliver = (event: unknown): void => {
    const { data, ports } = readEvent(event);
    listener(data, ports);
  };
  if (listensByEvent(port)) {
    port.addEventListener("message", deliver);
  } else if (listensByEmitter(port)) {
    port.on("message", deliver);
  } else {
    throw new TypeError("the port can be listened to by no known means");
  }
}
