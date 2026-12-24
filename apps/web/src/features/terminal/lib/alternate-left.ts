import { isResumeHint } from "@repo/sdk/terminal-channel";
import { SerializeAddon } from "@xterm/addon-serialize";
import type { IBuffer, Terminal } from "@xterm/xterm";

const ALTERNATE_SCREENS: ReadonlySet<number> = new Set([47, 1047, 1049]);
const ENTER_ALTERNATE = "\u001B[?1049h\u001B[H";
const CLEAR = "\u001B[0m\u001B[H\u001B[2J";

type ModeParams = readonly (number | number[])[];

type Screen = Pick<
  Terminal,
  "buffer" | "loadAddon" | "parser" | "rows" | "write"
>;

function switchesScreen(params: ModeParams): boolean {
  return params.some(
    (mode) => typeof mode === "number" && ALTERNATE_SCREENS.has(mode),
  );
}

function linesOf(buffer: IBuffer, rows: number) {
  return Array.from({ length: rows }, (_, row) =>
    buffer.getLine(buffer.baseY + row),
  );
}

export function isBlank(buffer: IBuffer, rows: number): boolean {
  return linesOf(buffer, rows).every(
    (line) => (line?.translateToString(true) ?? "").trim() === "",
  );
}

export function keepAlternateLeft(term: Screen) {
  const serializer = new SerializeAddon();
  term.loadAddon(serializer);
  let left: string | null = null;
  const shown = () =>
    serializer.serialize({ scrollback: 0, excludeModes: true });
  const handlers = [
    term.parser.registerCsiHandler({ prefix: "?", final: "h" }, (params) => {
      if (switchesScreen(params)) left = null;
      return false;
    }),
    term.parser.registerCsiHandler({ prefix: "?", final: "l" }, (params) => {
      const { active } = term.buffer;
      if (
        switchesScreen(params) &&
        active.type === "alternate" &&
        !isBlank(active, term.rows)
      ) {
        const whole = shown();
        const below = term.rows - 1 - active.cursorY;
        left = [
          whole.slice(
            whole.lastIndexOf(ENTER_ALTERNATE) + ENTER_ALTERNATE.length,
          ),
          "\u001B[0m",
          below > 0 ? `\u001B[${String(below)}B` : "",
        ].join("");
      }
      return false;
    }),
  ];
  return {
    takeLeft(): string | null {
      const { active } = term.buffer;
      if (left === null || active.type === "alternate") {
        return null;
      }
      const after =
        isBlank(active, term.rows) || isResumeHint(linesOf(active, term.rows))
          ? ""
          : `\r\n${shown()}`;
      const screen = `${CLEAR}${left}${after}`;
      left = null;
      return screen;
    },
    dispose(): void {
      for (const handler of handlers) handler.dispose();
      serializer.dispose();
    },
  };
}
