import type { DocumentHead } from "@repo/core/modules/document/domain/document/document.types";
import { DocumentListDomainService } from "@repo/core/modules/document/domain/services/document-list/document-list.domain-service";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type Language = "html" | "markdown";

interface Block {
  source: string;
  text: string;
  isHeading: boolean;
}

interface Written {
  language: Language;
  blocks: readonly Block[];
  isInitialPrompt: boolean;
  modifiedAt: number;
}

interface History {
  documents: readonly Written[];
}

const TITLE_LONGEST = 120;
const EXCERPT_LONGEST = 300;
const WORDS = "lorem ".repeat(60).trim();
const EXTENSION: Record<Language, string> = { markdown: "md", html: "html" };

const MARKDOWN: Block[] = [
  heading("# Rate limits", "Rate limits"),
  heading("### The **second** `part` ##", "The second part"),
  heading(`# ${"é".repeat(130)}`, "é".repeat(130)),
  text("Sliding window, *per* user.", "Sliding window, per user."),
  text(
    "See [the notes](a.md) and ![a chart](b.png)",
    "See the notes and a chart",
  ),
  text("- [x] done\n- to do", "done to do"),
  text("> quoted\n1. first", "quoted first"),
  text("a <b>tag</b> here", "a tag here"),
  text(">close", "close"),
  text(WORDS, WORDS),
  text("```sh\n# not a heading\n```", ""),
  text("````md\n```\n# still code\n````", ""),
  text("* * *", ""),
  text("---", ""),
  text("a < b <- c", "a < b <- c"),
  text("`List<int>` in `__init__`", "List<int> in __init__"),
  text("#", ""),
];

const HTML: Block[] = [
  heading("<h1 class='a'>Rate <em>limits</em></h1>", "Rate limits"),
  text("<p>Sliding&nbsp;window &amp; more</p>", "Sliding window & more"),
  text("<p>One</p><p>Two &#233;&#xE9;</p>", "One Two éé"),
  text("<p>Rate limits of a < b</p>", "Rate limits of a < b"),
  text("<!-- <h1>hidden</h1> -->", ""),
  text("<script>const a = '<h1>no</h1>';</script>", ""),
  text("<style>h1 { color: red }</style>", ""),
  text(`<div>${WORDS}</div>`, WORDS),
];

const HTML_TITLE = "<head><title>Rate limits</title></head>";
const FRONT_MATTER = "---\nname: plan\n# not a heading\n---";

function heading(source: string, said: string): Block {
  return { source, text: said, isHeading: true };
}

function text(source: string, said: string): Block {
  return { source, text: said, isHeading: false };
}

function written(
  language: Language,
  { blocks, ...rest }: Partial<Written> & Pick<Written, "blocks">,
): Written {
  return {
    language,
    blocks,
    isInitialPrompt: false,
    modifiedAt: 0,
    ...rest,
  };
}

function isAdmissible({ language, blocks, isInitialPrompt }: Written): boolean {
  const said = blocks.filter((block) => block.text !== "");
  if (language === "html") {
    return said.every(({ isHeading }, index) => !isHeading || index === 0);
  }
  const rules = blocks.filter(({ source }) => source === "---");
  return (
    (!isInitialPrompt || said[0]?.text !== WORDS) &&
    (rules.length < 2 || blocks[0] !== rules[0])
  );
}

const EVERY_DOCUMENT: Written[] = [
  ...MARKDOWN.flatMap((first) => [
    written("markdown", { blocks: [first] }),
    written("markdown", { blocks: [first], isInitialPrompt: true }),
    ...MARKDOWN.flatMap((second) => [
      written("markdown", { blocks: [first, second] }),
      written("markdown", {
        blocks: [first, second],
        isInitialPrompt: true,
        modifiedAt: 1,
      }),
    ]),
  ]),
  ...HTML.flatMap((first) => [
    written("html", { blocks: [first] }),
    ...HTML.map((second) =>
      written("html", { blocks: [first, second], modifiedAt: 1 }),
    ),
  ]),
  written("markdown", { blocks: [] }),
  written("html", { blocks: [] }),
].filter((document) => isAdmissible(document));

function cut(said: string, longest: number): string {
  return Array.from(said).slice(0, longest).join("").trimEnd();
}

function joined(blocks: readonly Block[]): string {
  return blocks
    .map((block) => block.text)
    .filter((said) => said !== "")
    .join(" ");
}

interface Read {
  title: string;
  excerpt: string;
}

function readOf({ blocks, isInitialPrompt }: Written, name: string): Read {
  const said = blocks.filter((block) => block.text !== "");
  const first = said.findIndex(({ isHeading }) => isHeading);
  const [opening] = said;
  if (first === -1 && isInitialPrompt && opening !== undefined) {
    const [line = "", ...rest] = plainLines(said);
    return { title: line, excerpt: rest.join(" ") };
  }
  return {
    title: said[first]?.text ?? name,
    excerpt: joined(said.slice(first + 1)),
  };
}

function plainLines(blocks: readonly Block[]): string[] {
  return blocks.flatMap((block) => {
    if (block.source.startsWith("- [x]")) return ["done", "to do"];
    return block.source.startsWith("> ") ? ["quoted", "first"] : [block.text];
  });
}

function nameOf(document: Written, index: number): string {
  return `plan-${String(index)}.${EXTENSION[document.language]}`;
}

interface Listed extends Read {
  name: string;
}

function model({ documents }: History): Observation[] {
  const named = documents.map((document, index) => ({
    document,
    name: nameOf(document, index),
  }));
  const listed: Listed[] = named
    .toSorted((one, other) =>
      one.document.modifiedAt === other.document.modifiedAt
        ? one.name < other.name
          ? -1
          : 1
        : other.document.modifiedAt - one.document.modifiedAt,
    )
    .map(({ document, name }) => {
      const { title, excerpt } = readOf(document, name);
      return {
        name,
        title: cut(title, TITLE_LONGEST),
        excerpt: cut(excerpt, EXCERPT_LONGEST),
      };
    });
  return [
    { checkpoint: "order", value: listed.map(({ name }) => name) },
    ...listed.map((read) => ({ checkpoint: "read", value: read })),
    ...documents.flatMap((document, index) =>
      document.language === "html"
        ? [
            {
              checkpoint: "read",
              value: {
                name: nameOf(document, index),
                title: "Rate limits",
                excerpt: cut(titledExcerpt(document), EXCERPT_LONGEST),
              },
            },
          ]
        : [
            {
              checkpoint: "read",
              value: listed.find(
                ({ name }) => name === nameOf(document, index),
              ),
            },
          ],
    ),
  ];
}

function titledExcerpt({ blocks }: Written): string {
  const said = blocks.filter((block) => block.text !== "");
  return joined(said[0]?.text === "Rate limits" ? said.slice(1) : said);
}

function headsOf({ documents }: History): DocumentHead[] {
  return documents.map((document, index) => ({
    kind: document.language,
    name: nameOf(document, index),
    path: `.verdikt/tasks/one/${nameOf(document, index)}`,
    head: document.blocks.map(({ source }) => source).join("\n\n"),
    modifiedAt: new Date(document.modifiedAt),
    initialPrompt: document.isInitialPrompt,
  }));
}

type Lists = Pick<DocumentListDomainService, "of" | "reading">;

const service = new DocumentListDomainService();

const REAL: Lists = {
  of: (heads) => service.of(heads),
  reading: (file) => service.reading(file),
};

function driverWith(lists: Lists): Driver<History> {
  return (history, observe) => {
    const heads = headsOf(history);
    const listed = lists.of(heads.toReversed());
    observe(
      "order",
      listed.map(({ name }) => name),
    );
    for (const { name, title, excerpt } of listed) {
      observe("read", { name, title, excerpt });
    }
    for (const file of heads) {
      const before = file.kind === "html" ? HTML_TITLE : FRONT_MATTER;
      const { title, excerpt } = lists.reading({
        ...file,
        head: `${before}\n${file.head}`,
      });
      observe("read", { name: file.name, title, excerpt });
    }
  };
}

const ORACLE: Oracle<History> = {
  name: "document list",
  owns: [
    "packages/core/src/modules/document/domain/services/document-list/document-list.domain-service.ts",
  ],
  laws: [
    {
      id: "the-newest-first-then-by-name",
      statement:
        "documents are listed by the time each was written, the most recent first, then by name, however they come",
      authority:
        'document GLOSSARY: "puts the list in order: by the time each was written, the most recent first, then by name"',
    },
    {
      id: "read-by-its-heading-and-first-words",
      statement:
        "a document is read by its first heading, the title of an HTML page before it, the first line of an initial prompt with no heading, or else its file name, in 120 characters at most, then by the 300 first characters after it, without marks, tags, code blocks or front matter",
      authority:
        'document GLOSSARY "Document title": "its first heading for Markdown, the title of an HTML page or else its first heading, or else its file name [...]. The initial prompt without a heading is read by its first line, like its task", "Excerpt": "The first words of a document after its title, without marks or tags"; document-list.spec "skips its front matter and its code blocks", "cuts a title at 120 characters and an excerpt at 300"',
    },
  ],
  limits:
    "Left out as questions: a rule of dashes on the first line with another below, which reads as front matter, a heading underlined with equal signs, a heading in a comment of Markdown and an HTML heading below some text. A first line longer than a title, a cut head and the other kinds are the spec's.",
  checkpoints: {
    order: "the-newest-first-then-by-name",
    read: "read-by-its-heading-and-first-words",
  },
  histories: fc
    .array(
      fc.record({
        document: fc.oneof(
          fc.record({
            language: fc.constant("markdown" as const),
            blocks: fc.array(fc.constantFrom(...MARKDOWN), { maxLength: 6 }),
          }),
          fc.record({
            language: fc.constant("html" as const),
            blocks: fc.array(fc.constantFrom(...HTML), { maxLength: 6 }),
          }),
        ),
        isInitialPrompt: fc.boolean(),
        modifiedAt: fc.nat(2),
      }),
      { minLength: 1, maxLength: 4 },
    )
    .map((documents) => ({
      documents: documents
        .map(({ document, ...rest }) => ({
          ...document,
          ...rest,
          isInitialPrompt:
            rest.isInitialPrompt && document.language === "markdown",
        }))
        .filter((document) => isAdmissible(document)),
    })),
  constructed: { "every chosen document": { documents: EVERY_DOCUMENT } },
  model,
  driver: driverWith(REAL),
  reach: {
    states: ["markdown", "html", "titled", "with no title"],
    classify: ({ documents }) =>
      documents.flatMap(({ language, blocks }) => [
        language,
        blocks.some(({ isHeading }) => isHeading) ? "titled" : "with no title",
      ]),
  },
  calibrations: [
    {
      name: "a list in the order it came",
      laws: ["the-newest-first-then-by-name"],
      driver: driverWith({
        ...REAL,
        of: (heads) => heads.flatMap((head) => service.of([head])),
      }),
    },
    {
      name: "an initial prompt read like any document",
      laws: ["read-by-its-heading-and-first-words"],
      driver: driverWith({
        of: (heads) =>
          service.of(heads.map((head) => ({ ...head, initialPrompt: false }))),
        reading: (file) => service.reading({ ...file, initialPrompt: false }),
      }),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, null, Written>(ORACLE, {
  starts: { "no document": null },
  actions: Object.fromEntries(
    EVERY_DOCUMENT.map((document) => [JSON.stringify(document), document]),
  ),
  history: ({ actions }) => ({ documents: actions }),
  admissible: ({ actions }) =>
    actions.length <= 1 ||
    (actions.length === 2 && actions.every(({ blocks }) => blocks.length <= 1)),
  state: null,
});
