import { readStaticKey } from "../../kit/ast.js";
import { isRouterFile } from "./host-file.js";
import {
  isStreamProcedure,
  readContextBinding,
  readProcedure,
  unwrapReturned,
} from "./router-handler.js";

const functionTypes = new Set([
  "ArrowFunctionExpression",
  "FunctionExpression",
]);
const buses = new Map([
  ["Query", "queryBus"],
  ["Command", "commandBus"],
]);
const busName = /Bus$/;

export const routerHandlerOnlyDelegates = {
  id: "router-handler-only-delegates",
  meta: {
    type: "problem",
    docs: {
      description:
        "Require every .handler() callback of an rpc/*.router.ts to send one query or command an input mapper builds, a command from the input and at most `context.actor`, on a bus from the oRPC context and map its result, or, for a watch… or on… procedure, to return one stream from a service of the context, given the input and the handler's abort signal as they are.",
    },
    schema: [],
    messages: {
      notInline:
        "Pass `.handler()` an inline callback, so every procedure's delegation reads in the router and the rest lives in core.",
      notADelegation:
        "A handler body is `toX(await context.queryBus.execute(toXQuery(input)))`, or the same with `commandBus` and a command: logic in the router runs outside the core module that owns it and its tests. Move this code into the handler of a core message and send that message here.",
      notAMessage:
        "`execute` takes the message an input mapper builds, as in `toGetHostInfoQuery()` or `toOpenTerminalCommand(input)`, so the mapper picks each field core receives and the router reads as the list of messages each procedure sends.",
      wrongBus:
        "`{{message}}` is a {{kind}}, so it goes on `context.{{bus}}`: the query bus answers reads, the command bus runs changes.",
      notFromContext:
        "Take the bus from the oRPC context, as in `({ context }) => context.queryBus.execute(...)`: the router is one constant, and each port's context carries what it calls.",
      notTheInput:
        "Pass the input mapper the handler's `input` as it is, and nothing else but `context.actor` after it for a command that says who runs it: picking and defaulting fields is the mapper's job, so it happens in one place.",
      computedArgument:
        "Pass the handler's input to the message as it is, or pick fields from it, with the handler's `signal` for a stream, because computing an argument here is logic that belongs in the message's handler.",
      streamUsesBus:
        "`{{procedure}}` pushes a stream, so it does not go through the bus, which answers once. Return a stream from a service of the context, as in `context.terminals.watchStatus(input)`.",
      notAStream:
        "`{{procedure}}` pushes a stream, so its body is one call on a service of the context that returns that stream, as in `context.terminals.watchStatus(input)`.",
    },
  },
  create(context) {
    if (!isRouterFile(context.filename)) return {};
    return {
      CallExpression(node) {
        const procedure = readProcedure(node);
        if (procedure === null) return;
        const callback = node.arguments[0];
        if (callback === undefined) return;
        if (!functionTypes.has(callback.type)) {
          context.report({ node: callback, messageId: "notInline" });
          return;
        }
        if (isStreamProcedure(procedure.name)) {
          inspectStream(context, callback, procedure.name);
          return;
        }
        inspectMessage(context, callback);
      },
    };
  },
};

function inspectMessage(context, callback) {
  const returned = unwrapReturned(callback);
  const execute = readMappedExecute(returned);
  if (execute === null) {
    context.report({
      node: returned ?? callback.body,
      messageId: "notADelegation",
    });
    return;
  }
  const bus = execute.callee.object;
  const busKey = bus.type === "MemberExpression" ? readStaticKey(bus) : null;
  if (busKey === null || !isContextMember(bus, callback)) {
    context.report({ node: bus, messageId: "notFromContext" });
    return;
  }
  const [message] = execute.arguments;
  if (
    execute.arguments.length !== 1 ||
    message.type !== "CallExpression" ||
    message.callee.type !== "Identifier"
  ) {
    context.report({ node: message ?? execute, messageId: "notAMessage" });
    return;
  }
  const name = message.callee.name;
  const kind = [...buses.keys()].find((suffix) => name.endsWith(suffix));
  if (kind !== undefined && buses.get(kind) !== busKey) {
    context.report({
      node: bus,
      messageId: "wrongBus",
      data: { message: name, kind: kind.toLowerCase(), bus: buses.get(kind) },
    });
    return;
  }
  const [input, actor, ...more] = message.arguments;
  const givesActor =
    kind === "Command" &&
    more.length === 0 &&
    actor !== undefined &&
    isInput(input, callback) &&
    isActor(actor, callback);
  if (givesActor) return;
  for (const argument of message.arguments) {
    if (!isInput(argument, callback))
      context.report({ node: argument, messageId: "notTheInput" });
  }
}

function readMappedExecute(returned) {
  const mapped =
    returned?.type === "CallExpression" && returned.arguments.length === 1
      ? returned.arguments[0]
      : null;
  const execute =
    mapped?.type === "AwaitExpression" &&
    mapped.argument.type === "CallExpression"
      ? mapped.argument
      : null;
  return execute?.callee.type === "MemberExpression" &&
    readStaticKey(execute.callee) === "execute"
    ? execute
    : null;
}

function inspectStream(context, callback, procedure) {
  const returned = unwrapReturned(callback);
  const call = returned?.type === "CallExpression" ? returned : null;
  const service =
    call?.callee.type === "MemberExpression" &&
    call.callee.object.type === "MemberExpression"
      ? call.callee.object
      : null;
  if (service === null || !isContextMember(service, callback)) {
    context.report({
      node: returned ?? callback.body,
      messageId: "notAStream",
      data: { procedure },
    });
    return;
  }
  if (busName.test(readStaticKey(service) ?? "")) {
    context.report({
      node: service,
      messageId: "streamUsesBus",
      data: { procedure },
    });
    return;
  }
  for (const argument of call.arguments) {
    if (!isPlainArgument(argument, callback))
      context.report({ node: argument, messageId: "computedArgument" });
  }
}

function isContextMember(member, callback) {
  const binding = readContextBinding(callback);
  if (binding === null) return false;
  const { object } = member;
  if (binding.kind === "local")
    return object.type === "Identifier" && object.name === binding.name;
  return (
    object.type === "MemberExpression" &&
    object.object.type === "Identifier" &&
    object.object.name === binding.name &&
    readStaticKey(object) === "context"
  );
}

function isActor(node, callback) {
  return (
    node.type === "MemberExpression" &&
    readStaticKey(node) === "actor" &&
    isContextMember(node, callback)
  );
}

function isInput(node, callback) {
  return isOption(node, callback, "input");
}

function isSignal(node, callback) {
  return isOption(node, callback, "signal");
}

function isOption(node, callback, option) {
  const [parameter] = callback.params;
  if (parameter?.type === "ObjectPattern") {
    const property = parameter.properties.find(
      (candidate) =>
        candidate.type === "Property" &&
        !candidate.computed &&
        candidate.key.type === "Identifier" &&
        candidate.key.name === option,
    );
    return (
      property?.value.type === "Identifier" &&
      node.type === "Identifier" &&
      node.name === property.value.name
    );
  }
  return (
    parameter?.type === "Identifier" &&
    node.type === "MemberExpression" &&
    node.object.type === "Identifier" &&
    node.object.name === parameter.name &&
    readStaticKey(node) === option
  );
}

function isPlainArgument(node, callback) {
  switch (node.type) {
    case "Literal":
      return true;
    case "TemplateLiteral":
      return node.expressions.length === 0;
    case "Identifier":
      return isInput(node, callback) || isSignal(node, callback);
    case "MemberExpression":
      return (
        isSignal(node, callback) ||
        (readStaticKey(node) !== null &&
          (isInput(node, callback) ||
            (!isSignal(node.object, callback) &&
              isPlainArgument(node.object, callback))))
      );
    case "ObjectExpression":
      return node.properties.every(
        (property) =>
          property.type === "Property" &&
          !property.computed &&
          property.kind === "init" &&
          !property.method &&
          isPlainArgument(property.value, callback),
      );
    default:
      return false;
  }
}
