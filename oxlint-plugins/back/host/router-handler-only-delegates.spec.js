import { suite } from "../../kit/cases.js";
import { inHost } from "./host-sandbox.js";
import { routerHandlerOnlyDelegates as rule } from "./router-handler-only-delegates.js";

const file = inHost("rpc/host.router.ts");
const router = (handlers) =>
  `import { implement } from "@orpc/server";\nimport { hostContract } from "@repo/sdk";\nconst os = implement(hostContract).$context();\nexport const hostRouter = os.router({\n${handlers}\n});\n`;
const says = {
  notInline: /^Pass `\.handler\(\)` an inline callback/,
  notADelegation: /^A handler body is `toX\(await context\.queryBus\.execute/,
  notAMessage: /^`execute` takes the message an input mapper builds/,
  notTheInput: /^Pass the input mapper the handler's `input` as it is/,
  wrongBus: (message, bus) =>
    new RegExp(`^\`${message}\` is a \\w+, so it goes on \`context\\.${bus}\``),
  notFromContext: /^Take the bus from the oRPC context/,
  computedArgument: /^Pass the handler's input to the message as it is/,
  streamUsesBus: (procedure) =>
    new RegExp(
      `^\`${procedure}\` pushes a stream, so it does not go through the bus`,
    ),
  notAStream: (procedure) =>
    new RegExp(`^\`${procedure}\` pushes a stream, so its body is one call`),
};

suite(rule, {
  accepts: [
    {
      title: "a query sent on the query bus and mapped",
      file,
      source: router(
        "  info: os.system.info.handler(async ({ context }) => toHostInfo(await context.queryBus.execute(toGetHostInfoQuery()))),",
      ),
    },
    {
      title: "a command sent with its input on the command bus",
      file,
      source: router(
        "  open: os.terminal.open.handler(async ({ context, input }) => toTerminalDone(await context.commandBus.execute(toOpenTerminalCommand(input)))),",
      ),
    },
    {
      title: "a command given who runs it, after its input",
      file,
      source: router(
        "  reply: os.comment.reply.handler(async ({ context, input }) => toCommentThread(await context.commandBus.execute(toReplyCommand(input, context.actor)))),",
      ),
    },
    {
      title: "a block body reaching the context through the options",
      file,
      source: router(
        "  info: os.system.info.handler(async function (options) {\n    return toHostInfo(await options.context.queryBus.execute(toGetHostInfoQuery(options.input)));\n  }),",
      ),
    },
    {
      title: "a renamed context",
      file,
      source: router(
        "  info: os.system.info.handler(async ({ context: deps }) => toHostInfo(await deps.queryBus.execute(toGetHostInfoQuery()))),",
      ),
    },
    {
      title: "a watch procedure returning a service stream",
      file,
      source: router(
        "  watchStatus: os.terminal.watchStatus.handler(({ context, input }) => context.terminals.watchStatus(input)),",
      ),
    },
    {
      title: "a watch procedure that stops with the handler's signal",
      file,
      source: router(
        "  watchStatuses: os.session.watchStatuses.handler(({ context, signal }) => context.sessions.watchStatuses({ signal })),",
      ),
    },
    {
      title: "a watch procedure reaching the signal through the options",
      file,
      source: router(
        "  watchStatuses: os.session.watchStatuses.handler((options) => options.context.sessions.watchStatuses({ signal: options.signal })),",
      ),
    },
    {
      title: "an on procedure returning a service stream",
      file,
      source: router(
        "  onExit: os.terminal.onExit.handler(({ context }) => context.terminals.onExit()),",
      ),
    },
    {
      title: "logic in a file that is not a router",
      file: inHost("rpc/rpc.server.ts"),
      source: "os.system.info.handler(() => { const x = 1; return x; });",
    },
    {
      title: "logic in a router spec",
      file: inHost("rpc/host.router.spec.ts"),
      source: "os.system.info.handler(() => { const x = 1; return x; });",
    },
  ],
  rejects: [
    {
      title: "a command given another value of the context",
      file,
      source: router(
        "  reply: os.comment.reply.handler(async ({ context, input }) => toCommentThread(await context.commandBus.execute(toReplyCommand(input, context.logger)))),",
      ),
      problems: [{ says: says.notTheInput }],
    },
    {
      title: "a command given who runs it in the place of its input",
      file,
      source: router(
        "  reply: os.comment.reply.handler(async ({ context, input }) => toCommentThread(await context.commandBus.execute(toReplyCommand(context.actor)))),",
      ),
      problems: [{ says: says.notTheInput }],
    },
    {
      title: "a query given who runs it",
      file,
      source: router(
        "  reply: os.comment.reply.handler(async ({ context, input }) => toCommentThread(await context.queryBus.execute(toGetThreadQuery(input, context.actor)))),",
      ),
      problems: [{ says: says.notTheInput }],
    },
    {
      title: "a handler calling a service directly",
      file,
      source: router(
        "  info: os.system.info.handler(({ context }) => context.system.info()),",
      ),
      problems: [{ says: says.notADelegation, line: 5 }],
    },
    {
      title: "a handler returning the bus result unmapped",
      file,
      source: router(
        "  info: os.system.info.handler(({ context }) => context.queryBus.execute(toGetHostInfoQuery())),",
      ),
      problems: [{ says: says.notADelegation }],
    },
    {
      title: "a handler with a statement before the call",
      file,
      source: router(
        "  info: os.system.info.handler(async ({ context }) => {\n    const info = await context.queryBus.execute(toGetHostInfoQuery());\n    return toHostInfo(info);\n  }),",
      ),
      problems: [{ says: says.notADelegation }],
    },
    {
      title: "a handler building its result",
      file,
      source: router(
        "  info: os.system.info.handler(() => ({ version: '1' })),",
      ),
      problems: [{ says: says.notADelegation }],
    },
    {
      title: "a bus captured from the module scope",
      file,
      source: router(
        "  info: os.system.info.handler(async () => toHostInfo(await queryBus.execute(toGetHostInfoQuery()))),",
      ),
      problems: [{ says: says.notFromContext }],
    },
    {
      title: "a bus read from something other than the context",
      file,
      source: router(
        "  info: os.system.info.handler(async ({ context, input }) => toHostInfo(await input.queryBus.execute(toGetHostInfoQuery()))),",
      ),
      problems: [{ says: says.notFromContext }],
    },
    {
      title: "a message built elsewhere",
      file,
      source: router(
        "  info: os.system.info.handler(async ({ context }) => toHostInfo(await context.queryBus.execute(query))),",
      ),
      problems: [{ says: says.notAMessage }],
    },
    {
      title: "a command on the query bus",
      file,
      source: router(
        "  open: os.terminal.open.handler(async ({ context, input }) => toTerminalDone(await context.queryBus.execute(toOpenTerminalCommand(input)))),",
      ),
      problems: [
        { says: says.wrongBus("toOpenTerminalCommand", "commandBus") },
      ],
    },
    {
      title: "a query on the command bus",
      file,
      source: router(
        "  info: os.system.info.handler(async ({ context }) => toHostInfo(await context.commandBus.execute(toGetHostInfoQuery()))),",
      ),
      problems: [{ says: says.wrongBus("toGetHostInfoQuery", "queryBus") }],
    },
    {
      title: "a message built in the router",
      file,
      source: router(
        "  open: os.terminal.open.handler(async ({ context, input }) => toTerminalDone(await context.commandBus.execute(new OpenTerminalCommand(input)))),",
      ),
      problems: [{ says: says.notAMessage }],
    },
    {
      title: "fields picked in the router instead of the mapper",
      file,
      source: router(
        "  open: os.terminal.open.handler(async ({ context, input }) => toTerminalDone(await context.commandBus.execute(toOpenTerminalCommand({ terminalId: input.terminalId })))),",
      ),
      problems: [{ says: says.notTheInput }],
    },
    {
      title: "a captured value passed to the mapper",
      file,
      source: router(
        "  open: os.terminal.open.handler(async ({ context }) => toTerminalDone(await context.commandBus.execute(toOpenTerminalCommand(defaults)))),",
      ),
      problems: [{ says: says.notTheInput }],
    },
    {
      title: "a computed argument to a stream service",
      file,
      source: router(
        "  watchStatus: os.terminal.watchStatus.handler(({ context, input }) => context.terminals.watchStatus(input.id.trim())),",
      ),
      problems: [{ says: says.computedArgument }],
    },
    {
      title: "a watch procedure with a signal of its own",
      file,
      source: router(
        "  watchStatuses: os.session.watchStatuses.handler(({ context }) => context.sessions.watchStatuses({ signal: AbortSignal.timeout(5) })),",
      ),
      problems: [{ says: says.computedArgument }],
    },
    {
      title: "a watch procedure reading a field of the handler's signal",
      file,
      source: router(
        "  watchStatuses: os.session.watchStatuses.handler(({ context, signal }) => context.sessions.watchStatuses({ signal: signal.aborted })),",
      ),
      problems: [{ says: says.computedArgument }],
    },
    {
      title: "a watch procedure defaulting the handler's signal",
      file,
      source: router(
        "  watchStatuses: os.session.watchStatuses.handler(({ context, signal }) => context.sessions.watchStatuses({ signal: signal ?? null })),",
      ),
      problems: [{ says: says.computedArgument }],
    },
    {
      title: "a watch procedure going through the bus",
      file,
      source: router(
        "  watchStatus: os.terminal.watchStatus.handler(({ context }) => context.queryBus.execute(toWatchStatusQuery())),",
      ),
      problems: [{ says: says.streamUsesBus("watchStatus") }],
    },
    {
      title: "an on procedure calling an imported function",
      file,
      source: router("  onExit: os.terminal.onExit.handler(() => exits()),"),
      problems: [{ says: says.notAStream("onExit") }],
    },
    {
      title: "a handler given a function reference",
      file,
      source: router("  info: os.system.info.handler(readInfo),"),
      problems: [{ says: says.notInline }],
    },
  ],
});
