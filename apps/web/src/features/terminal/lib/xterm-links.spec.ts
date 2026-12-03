import { type ILink, type ILinkProvider, Terminal } from "@xterm/xterm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { attachLinks } from "~/features/terminal/lib/xterm-links";

const notify = vi.hoisted(() => vi.fn());

vi.mock("~/lib/notify", () => ({ notify }));

const CELL = { width: 8, height: 17 };
const SIZE = { cols: 40, rows: 10 };

type Linked = {
  term: Terminal;
  onLinkHover: ReturnType<typeof vi.fn>;
  onPathOpen: ReturnType<typeof vi.fn>;
  provider: ILinkProvider;
  paths: ILinkProvider;
};

const ROOT = "/w/fix-login";

const PLAIN = new MouseEvent("mouseup");
const COMMAND = new MouseEvent("mouseup", { metaKey: true });
const CONTROL = new MouseEvent("mouseup", { ctrlKey: true });
const BOTH = new MouseEvent("mouseup", { metaKey: true, ctrlKey: true });
const MOVE = new MouseEvent("mousemove");

const terminals: Terminal[] = [];
let windowOpen: ReturnType<typeof vi.fn>;

beforeEach(() => {
  notify.mockClear();
  windowOpen = vi.fn();
  vi.stubGlobal("open", windowOpen);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  for (const term of terminals.splice(0)) term.dispose();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function linked(
  platform: string | null = "darwin",
  shownIn: { root: string | null } | null = { root: ROOT },
): Linked {
  const container = document.createElement("div");
  document.body.append(container);
  const term = new Terminal({ ...SIZE, allowProposedApi: true });
  terminals.push(term);
  term.open(container);
  const screen = term.element?.querySelector(".xterm-screen");
  if (!screen) {
    throw new Error("the terminal opened no screen");
  }
  Object.defineProperties(screen, {
    offsetWidth: { value: SIZE.cols * CELL.width },
    offsetHeight: { value: SIZE.rows * CELL.height },
  });
  const register = vi.spyOn(term, "registerLinkProvider");
  const onLinkHover = vi.fn();
  const onPathOpen = vi.fn();
  attachLinks(term, {
    callbacks: {
      onLinkHover,
      pathLinks: () =>
        shownIn === null ? null : { root: shownIn.root, open: onPathOpen },
    },
    platform,
  });
  const [provider, paths] = register.mock.calls.map(([given]) => given);
  if (provider === undefined || paths === undefined) {
    throw new Error("the web and path link providers were not registered");
  }
  return { term, onLinkHover, onPathOpen, provider, paths };
}

async function written(term: Terminal, data: string): Promise<void> {
  await new Promise<void>((resolve) => {
    term.write(data, resolve);
  });
}

async function linksOnRow(provider: ILinkProvider, row: number) {
  return new Promise<ILink[]>((resolve) => {
    provider.provideLinks(row, (found) => {
      resolve(found ?? []);
    });
  });
}

it("links each web address of a row, and leaves other schemes as text", async () => {
  const { term, provider } = linked();
  await written(
    term,
    "see https://example.com/plain, file:///etc/passwd and http://a.io\r\n",
  );

  const links = await linksOnRow(provider, 1);

  expect(links.map(({ text, range }) => ({ text, range }))).toEqual([
    {
      text: "https://example.com/plain",
      range: { start: { x: 5, y: 1 }, end: { x: 29, y: 1 } },
    },
    {
      text: "http://a.io",
      range: { start: { x: 15, y: 2 }, end: { x: 25, y: 2 } },
    },
  ]);
});

it("links a whole address that wraps onto the next row, from either row", async () => {
  const { term, provider } = linked();
  await written(term, `${"x".repeat(30)} https://example.com/long\r\n`);

  const fromFirst = await linksOnRow(provider, 1);
  const fromSecond = await linksOnRow(provider, 2);

  expect(fromFirst.map(({ text, range }) => ({ text, range }))).toEqual([
    {
      text: "https://example.com/long",
      range: { start: { x: 32, y: 1 }, end: { x: 15, y: 2 } },
    },
  ]);
  expect(fromSecond.map(({ range }) => range)).toEqual(
    fromFirst.map(({ range }) => range),
  );
});

it("gives no link for a row without a web address it can read", async () => {
  const { term, provider } = linked();
  await written(term, "nothing to open here, nor https://[broken\r\n");

  expect(await linksOnRow(provider, 1)).toEqual([]);
});

it("links a plain address whose host is written in another alphabet", async () => {
  const { term, provider } = linked();
  await written(term, "https://аpple.com/login\r\n");

  const [link] = await linksOnRow(provider, 1);

  expect(link?.text).toBe("https://аpple.com/login");
});

it("shows the parts of a hovered plain address and where it starts, and nothing once left", async () => {
  const { term, provider, onLinkHover } = linked();
  await written(term, "\r\n\r\n   https://аpple.com/login\r\n");

  const [link] = await linksOnRow(provider, 3);
  link?.hover?.(MOVE, link.text);
  link?.leave?.(MOVE, link.text);

  expect(onLinkHover.mock.calls).toEqual([
    [
      {
        kind: "web",
        scheme: "https://",
        host: "xn--pple-43d.com",
        rest: "/login",
        lookalike: true,
        opensWith: "⌘",
        place: { left: 3 * CELL.width, top: 2 * CELL.height, height: 17 },
      },
    ],
    [undefined],
  ]);
});

it("places a hovered link from the rows shown, not from the top of the scrollback", async () => {
  const { term, provider, onLinkHover } = linked();
  await written(term, `${"\r\n".repeat(15)}https://example.com\r\n`);

  const [link] = await linksOnRow(provider, 16);
  link?.hover?.(MOVE, link.text);

  expect(term.buffer.active.viewportY).toBe(7);
  expect(onLinkHover).toHaveBeenCalledWith(
    expect.objectContaining({
      place: { left: 0, top: 8 * CELL.height, height: CELL.height },
    }),
  );
});

it.each([
  {
    platform: "darwin",
    opensOn: [COMMAND, BOTH],
    refused: [PLAIN, CONTROL],
    key: "⌘",
  },
  {
    platform: "linux",
    opensOn: [CONTROL],
    refused: [PLAIN, COMMAND],
    key: "Ctrl",
  },
  {
    platform: null,
    opensOn: [CONTROL],
    refused: [PLAIN, COMMAND],
    key: "Ctrl",
  },
])(
  "on $platform, opens a link only on a click with its key held, and names $key",
  async ({ platform, opensOn, refused, key }) => {
    const { term, provider, onLinkHover } = linked(platform);
    await written(term, "https://example.com/plain\r\n");

    const [link] = await linksOnRow(provider, 1);
    link?.hover?.(MOVE, link.text);
    for (const click of refused) {
      link?.activate(click, link.text);
    }
    expect(windowOpen).not.toHaveBeenCalled();
    for (const click of opensOn) {
      link?.activate(click, link.text);
    }

    expect(windowOpen.mock.calls).toEqual(
      opensOn.map(() => ["https://example.com/plain", "_blank", "noopener"]),
    );
    expect(onLinkHover).toHaveBeenCalledWith(
      expect.objectContaining({ opensWith: key }),
    );
  },
);

it("opens a web link in the browser without a toast", async () => {
  const opened = vi.spyOn(window, "open").mockReturnValue(null);
  const { term, provider } = linked("darwin");
  await written(term, "https://example.com/plain?x=1\r\n");

  const [link] = await linksOnRow(provider, 1);
  link?.activate(PLAIN, link.text);
  expect(opened).not.toHaveBeenCalled();
  link?.activate(COMMAND, link.text);

  expect(opened).toHaveBeenCalledExactlyOnceWith(
    "https://example.com/plain?x=1",
    "_blank",
    "noopener",
  );
  expect(notify).not.toHaveBeenCalled();
});

it("follows the same rule for a link the program marks itself (OSC 8)", () => {
  const { term, onLinkHover } = linked("darwin");
  const links = term.options.linkHandler;
  const range = { start: { x: 3, y: 2 }, end: { x: 9, y: 2 } };

  links?.hover?.(MOVE, "https://аpple.com", range);
  links?.hover?.(MOVE, "file:///etc/passwd", range);
  links?.activate(PLAIN, "https://example.com", range);
  links?.activate(COMMAND, "file:///etc/passwd", range);
  links?.activate(COMMAND, "https://example.com", range);
  links?.leave?.(MOVE, "https://аpple.com", range);

  expect(links?.allowNonHttpProtocols).toBe(false);
  expect(onLinkHover.mock.calls).toEqual([
    [
      {
        kind: "web",
        scheme: "https://",
        host: "xn--pple-43d.com",
        rest: "",
        lookalike: true,
        opensWith: "⌘",
        place: { left: 2 * CELL.width, top: CELL.height, height: 17 },
      },
    ],
    [undefined],
    [undefined],
  ]);
  expect(windowOpen.mock.calls).toEqual([
    ["https://example.com/", "_blank", "noopener"],
  ]);
});

it("links a path of the worktree, shows it as written, and opens it only on a click with ⌘ held on macOS", async () => {
  const { term, paths, onLinkHover, onPathOpen } = linked();
  await written(term, "\r\n  failed at src/a.ts:12:5 and /etc/hosts\r\n");

  const links = await linksOnRow(paths, 2);
  const [link] = links;
  link?.hover?.(MOVE, link.text);
  link?.activate(PLAIN, link.text);
  link?.activate(COMMAND, link.text);
  link?.activate(CONTROL, link.text);
  link?.leave?.(MOVE, link.text);

  expect(links.map(({ text, range }) => ({ text, range }))).toEqual([
    {
      text: "src/a.ts:12:5",
      range: { start: { x: 13, y: 2 }, end: { x: 25, y: 2 } },
    },
  ]);
  expect(onLinkHover.mock.calls).toEqual([
    [
      {
        kind: "path",
        written: "src/a.ts:12:5",
        target: { path: "src/a.ts", line: 12, column: 5 },
        opensWith: "⌘",
        place: { left: 12 * CELL.width, top: CELL.height, height: 17 },
      },
    ],
    [undefined],
  ]);
  expect(onPathOpen.mock.calls).toEqual([
    [{ path: "src/a.ts", line: 12, column: 5 }],
  ]);
});

it("links no path while the worktree has no path yet", async () => {
  const { term, paths } = linked("darwin", { root: null });
  await written(term, "src/a.ts\r\n");

  expect(await linksOnRow(paths, 1)).toEqual([]);
});

it("links no path while nobody shows the terminal", async () => {
  const { term, paths } = linked("darwin", null);
  await written(term, "src/a.ts\r\n");

  expect(await linksOnRow(paths, 1)).toEqual([]);
});

it("links no path inside a web address, which stays one link", async () => {
  const { term, provider, paths } = linked();
  await written(term, "https://example.com/src/a.ts\r\n");

  expect(await linksOnRow(paths, 1)).toEqual([]);
  expect((await linksOnRow(provider, 1)).map(({ text }) => text)).toEqual([
    "https://example.com/src/a.ts",
  ]);
});
