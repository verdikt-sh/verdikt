import type { OwnCommands } from "./command-card.js";

export interface CommandNounsInput {
  readonly nouns: readonly [string, ...string[]];
  readonly does: string;
  readonly next?: string;
}

export const COMMAND_NOUNS: readonly CommandNounsInput[] = [
  { nouns: ["task"], does: "create, follow, turn on or off, archive, restore" },
  {
    nouns: ["session"],
    does: "start, read its screen, send it a message, interrupt it",
  },
  {
    nouns: ["document", "file"],
    does: "list and read what a task holds, delete a document",
  },
  {
    nouns: ["comment"],
    does: "read, add, answer, resolve comments on a document",
  },
  {
    nouns: ["search"],
    does: "find tasks, sessions, documents, flows by words",
  },
  {
    nouns: ["flow"],
    does: "list, write, check, test, trust flows",
    next: "Start one: verdikt task new '/ship' --input version=2",
  },
  {
    nouns: ["tool"],
    does: "find, run, write, check the tools of a project",
  },
  {
    nouns: ["run", "step"],
    does: "follow a run: pause, stop, run again, answer, approve",
  },
  {
    nouns: ["label", "cost"],
    does: "say which client a task is for, print what the agents cost",
  },
  {
    nouns: ["automation"],
    does: "start a flow on a schedule: create, run, change",
  },
  { nouns: ["variant"], does: "see and compare the changes of variants" },
  { nouns: ["script"], does: "run, stop, trust, read the scripts of a task" },
  { nouns: ["repo", "skill"], does: "repos, their branches, their skills" },
  {
    nouns: ["agent", "account"],
    does: "the agents of this device, their models, their accounts",
  },
  {
    nouns: ["organization", "member"],
    does: "connect, invite, remove, reset a password",
  },
  { nouns: ["device", "sync"], does: "signed-in devices, state of the sync" },
  {
    nouns: ["secret", "mcp"],
    does: "secrets of flows, sign-in to MCP servers",
  },
  {
    nouns: ["insights", "storage"],
    does: "figures, frictions, what the server keeps",
  },
  {
    nouns: ["preference", "shortcut"],
    does: "read and change settings, theme, shortcuts",
  },
  { nouns: ["open"], does: "open a task or a file in another app" },
  {
    nouns: ["app", "update", "version"],
    does: "show, quit, move, update Verdikt",
  },
  {
    nouns: ["notification", "export"],
    does: "their state and a test, export everything",
  },
  { nouns: ["report", "diagnostics"], does: "report a problem of Verdikt" },
  { nouns: ["question"], does: "what an agent asked and is still open" },
  { nouns: ["command-line"], does: "install or remove this command" },
  {
    nouns: ["friction", "output"],
    does: "from a session: what slowed you down, a step's outputs",
  },
];

export const hostCommands = {
  showTask: {
    command: "task show [task]",
    help: "Print a task, yours or a member's: sessions, documents and runs",
    also: ["status of a task", "details"],
    takes: ["watch"],
    effect: "read",
    example: "verdikt task show 7f3a",
  },
  search: {
    command: "search <words...>",
    help: "Find tasks, sessions, repos and flows by name, documents by name or text",
    also: ["find", "look for", "where is"],
    effect: "read",
    example: "verdikt search login",
  },
  documentLink: {
    command: "document link <document>",
    help: "Print the link that opens a document for your colleagues",
    also: ["copy link", "share a document"],
    takes: ["task"],
    effect: "read",
    example: "verdikt document link plan.md --task 7f3a",
  },
  shortcutList: {
    command: "shortcut list",
    help: "List the keyboard shortcuts of the app, their id and their keys",
    also: ["keyboard", "keys", "hotkeys"],
    effect: "read",
    example: "verdikt shortcut list",
  },
  shortcutSet: {
    command: "shortcut set <id> <keys>",
    help: "Give a shortcut other keys, or none",
    also: ["rebind a key", "change a shortcut"],
    effect: "act",
    question: "change the keys of the shortcut",
    done: "Changed",
    example: "verdikt shortcut set command-menu cmd+j",
  },
  shortcutReset: {
    command: "shortcut reset [id]",
    help: "Give a shortcut its first keys back, or all of them",
    effect: "act",
    question: "give its first keys back to the shortcut",
    done: "Reset",
    example: "verdikt shortcut reset command-menu",
  },
  appShow: {
    command: "app show [task]",
    help: "Bring the window to the front, on a task, a session or a document",
    also: ["open the window", "focus"],
    options: {
      document: { value: "document", help: "A document of the task" },
    },
    takes: ["session"],
    effect: "act",
    question: "bring the window to the front on",
    done: "Showed",
    example: "verdikt app show 7f3a",
  },
  appOpen: {
    command: "app open",
    help: "Start Verdikt, for a person only",
    also: ["launch the app"],
    effect: "act",
    question: "start Verdikt",
    done: "Opened Verdikt",
    example: "verdikt app open",
  },
  questionShow: {
    command: "question show <question>",
    help: "Print a question an agent asked, and what came of it",
    takes: ["wait"],
    effect: "read",
    example: "verdikt question show 7f3a --wait",
  },
  friction: {
    command: "friction <words...>",
    help: "Say in one sentence what slowed you down, inside a session",
    effect: "act",
    question: "say what slowed it down",
    done: "Friction reported",
    example: "verdikt friction 'the tests need a database nobody documents'",
  },
  output: {
    command: "output <outputs...>",
    help: "Give the outputs of the step you play, inside a session or a step",
    also: ["result of a step"],
    effect: "act",
    question: "give the outputs of the step",
    done: "Recorded",
    example: "verdikt output url=https://example.com",
  },
  flowCheck: {
    command: "flow check <flow>",
    help: "Check the file of a flow you are writing, inside a session",
    also: ["validate", "lint a flow"],
    effect: "read",
    example: "verdikt flow check ship",
  },
  toolCheck: {
    command: "tool check [tool]",
    help: "Say what is wrong with a tool, or with any of them; runs nothing",
    also: ["validate a tool", "lint a tool"],
    options: {
      repo: { value: "repo", help: "The repo the tool is of" },
      personal: { help: "Your personal tools only" },
    },
    effect: "read",
    example: "verdikt tool check videos/resize",
  },
  flowAnswer: {
    command: "flow answer",
    help: "Give back the answer of a person, for a notify script only",
    options: {
      ask: { value: "id", help: "The question that was notified" },
      choice: { value: "choice", help: "The choice they made" },
      by: { value: "who", help: "Who answered" },
      via: { value: "where", help: "Where they answered" },
      note: { value: "text", help: "What they added" },
    },
    effect: "act",
    question: "record the answer of a person",
    done: "Answer recorded.",
    example: "verdikt flow answer --ask 7f3a --choice yes",
  },
  help: {
    command: "help [words...]",
    help: "Say what can be done and how, or find a command by its words",
    effect: "read",
    example: "verdikt help comment",
  },
  completion: {
    command: "completion <shell>",
    help: "Print the completion script of zsh, bash or fish",
    effect: "read",
    example: "verdikt completion zsh",
    examples: [
      "echo 'source <(verdikt completion zsh)' >> ~/.zshrc",
      "echo 'eval \"$(verdikt completion bash)\"' >> ~/.bashrc",
      "verdikt completion fish > ~/.config/fish/completions/verdikt.fish",
    ],
  },
} as const satisfies OwnCommands;
