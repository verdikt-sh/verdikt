import { suite } from "../../kit/cases.js";
import { inHost } from "./host-sandbox.js";
import { rpcMapperReturnsLiteral as rule } from "./rpc-mapper-returns-literal.js";

const file = inHost("rpc/mappers/system.mapper.ts");
const command = `import { OpenTerminalCommand } from "@repo/core/modules/terminal/commands/open-terminal/open-terminal.command";\nimport { GetHostInfoQuery } from "@repo/core/modules/system/queries/get-host-info/get-host-info.query";\nimport type { OpenTerminalInput } from "@repo/sdk";\n`;
const head = `import type { GetHostInfoResponseDto } from "@repo/core/modules/system/queries/get-host-info/get-host-info.response.dto";\nimport type { HostInfo, TerminalDone } from "@repo/sdk";\n`;
const says = {
  notTyped: (name) => new RegExp(`^Annotate \`${name}\` with the type`),
  notALiteral: (name) => new RegExp(`^\`${name}\` returns one object literal`),
  spread: /^Name each field instead of spreading/,
  messageNotTyped: (name) =>
    new RegExp(`^Annotate \`${name}\` with the message it builds`),
  messageNotLiteral: (name) =>
    new RegExp(`^\`${name}\` returns \`new \\w+\\(\\{ \\.\\.\\. \\}\\)\``),
  notACoreMessage: (message) =>
    new RegExp(`^\`${message}\` is not imported from a core`),
  wholeInput: /^Do not pass `input` whole/,
  cast: /^Do not cast inside a mapper/,
  anyType: /^No `any` in a mapper/,
};

suite(rule, {
  accepts: [
    {
      title: "a mapper copying each field into a literal",
      file,
      source: `${head}export function toHostInfo(info: GetHostInfoResponseDto): HostInfo {\n  return { version: info.version, bootMs: info.bootMs };\n}\n`,
    },
    {
      title: "a mapper typed from a contract entry of the sdk",
      file: inHost("rpc/mappers/notification.mapper.ts"),
      source: `import type { NotificationDone } from "@repo/sdk/notification";\nexport function toNotificationDone(_done: null): NotificationDone {\n  return null;\n}\n`,
    },
    {
      title: "a mapper returning null",
      file: inHost("rpc/mappers/terminal.mapper.ts"),
      source: `${head}export function toTerminalDone(_done: null): TerminalDone {\n  return null;\n}\n`,
    },
    {
      title: "a mapper of a nullable output that answers null first",
      file: inHost("rpc/mappers/note.mapper.ts"),
      source: `import type { GetNoteResponseDto } from "@repo/core/modules/note/queries/get-note/get-note.response.dto";\nimport type { NoteFound } from "@repo/sdk";\nexport function toNoteFound(found: GetNoteResponseDto): NoteFound {\n  if (found === null) {\n    return null;\n  }\n  return { id: found.id };\n}\n`,
    },
    {
      title: "an arrow mapper with an expression body",
      file,
      source: `${head}export const toHostInfo = (info: GetHostInfoResponseDto): HostInfo => ({ version: info.version });\n`,
    },
    {
      title: "an input mapper naming each field of the command",
      file: inHost("rpc/mappers/terminal.mapper.ts"),
      source: `${command}export function toOpenTerminalCommand(input: OpenTerminalInput): OpenTerminalCommand {\n  return new OpenTerminalCommand({ terminalId: input.terminalId, cwd: input.cwd ?? null });\n}\n`,
    },
    {
      title: "an input mapper building a query without props",
      file,
      source: `${command}export const toGetHostInfoQuery = (): GetHostInfoQuery => new GetHostInfoQuery();\n`,
    },
    {
      title: "a mapper spec",
      file: inHost("rpc/mappers/system.mapper.spec.ts"),
      source: "export function build() { return { ...a }; }\n",
    },
    {
      title: "a router file",
      file: inHost("rpc/host.router.ts"),
      source: "export function build() { return { ...a }; }\n",
    },
  ],
  rejects: [
    {
      title: "a mapper typed from a helper entry of the sdk",
      file: inHost("rpc/mappers/notification.mapper.ts"),
      source: `import type { NotificationTarget } from "@repo/sdk/electron-bridge";\nexport function toTarget(_done: null): NotificationTarget {\n  return null;\n}\n`,
      problems: [{ says: says.notTyped("toTarget") }],
    },
    {
      title: "a guard that answers something other than null",
      file: inHost("rpc/mappers/note.mapper.ts"),
      source: `import type { GetNoteResponseDto } from "@repo/core/modules/note/queries/get-note/get-note.response.dto";\nimport type { NoteFound } from "@repo/sdk";\nexport function toNoteFound(found: GetNoteResponseDto): NoteFound {\n  if (found === null) {\n    return { id: "none" };\n  }\n  return { id: found.id };\n}\n`,
      problems: [{ says: says.notALiteral("toNoteFound") }],
    },
    {
      title: "a mapper without a return type",
      file,
      source: `${head}export function toHostInfo(info: GetHostInfoResponseDto) {\n  return { version: info.version };\n}\n`,
      problems: [{ says: says.notTyped("toHostInfo") }],
    },
    {
      title: "a mapper returning the core dto type",
      file,
      source: `${head}export function toHostInfo(info: GetHostInfoResponseDto): GetHostInfoResponseDto {\n  return { version: info.version };\n}\n`,
      problems: [{ says: says.notTyped("toHostInfo") }],
    },
    {
      title: "a mapper returning a type of its own",
      file,
      source: `${head}type Info = { version: string };\nexport function toHostInfo(info: GetHostInfoResponseDto): Info {\n  return { version: info.version };\n}\n`,
      problems: [{ says: says.notTyped("toHostInfo") }],
    },
    {
      title: "a mapper returning its input",
      file,
      source: `${head}export function toHostInfo(info: GetHostInfoResponseDto): HostInfo {\n  return info;\n}\n`,
      problems: [{ says: says.notALiteral("toHostInfo") }],
    },
    {
      title: "a mapper building its result in steps",
      file,
      source: `${head}export function toHostInfo(info: GetHostInfoResponseDto): HostInfo {\n  const out = { version: info.version };\n  return out;\n}\n`,
      problems: [{ says: says.notALiteral("toHostInfo") }],
    },
    {
      title: "an input mapper passing the input whole",
      file,
      source: `${command}export function toOpenTerminalCommand(input: OpenTerminalInput): OpenTerminalCommand {\n  return new OpenTerminalCommand(input);\n}\n`,
      problems: [{ says: says.messageNotLiteral("toOpenTerminalCommand") }],
    },
    {
      title: "an input mapper passing the input as a field",
      file,
      source: `${command}export function toOpenTerminalCommand(input: OpenTerminalInput): OpenTerminalCommand {\n  return new OpenTerminalCommand({ props: input });\n}\n`,
      problems: [{ says: says.wholeInput }],
    },
    {
      title: "an input mapper spreading the input",
      file,
      source: `${command}export function toOpenTerminalCommand(input: OpenTerminalInput): OpenTerminalCommand {\n  return new OpenTerminalCommand({ ...input });\n}\n`,
      problems: [{ says: says.spread }],
    },
    {
      title: "an input mapper without its return type",
      file,
      source: `${command}export function toOpenTerminalCommand(input: OpenTerminalInput) {\n  return new OpenTerminalCommand({ terminalId: input.terminalId });\n}\n`,
      problems: [{ says: says.messageNotTyped("toOpenTerminalCommand") }],
    },
    {
      title: "an input mapper building something that is not a core message",
      file,
      source: `${command}export function toDate(input: OpenTerminalInput): Date {\n  return new Date(input.terminalId);\n}\n`,
      problems: [{ says: says.notACoreMessage("Date") }],
    },
    {
      title: "a cast and an any inside a mapper",
      file,
      source: `${command}export function toOpenTerminalCommand(input: any): OpenTerminalCommand {\n  return new OpenTerminalCommand({ terminalId: input.terminalId as string });\n}\n`,
      problems: [{ says: says.anyType }, { says: says.cast }],
    },
    {
      title: "a mapper spreading its input",
      file,
      source: `${head}export const toHostInfo = (info: GetHostInfoResponseDto): HostInfo => ({ ...info, bootMs: null });\n`,
      problems: [{ says: says.spread }],
    },
  ],
});
