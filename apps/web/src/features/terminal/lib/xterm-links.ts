import type {
  IBufferCellPosition,
  IBufferRange,
  IDisposable,
  ILink,
  ILinkHandler,
  ILinkProvider,
  Terminal,
} from "@xterm/xterm";

import { cellSizeOf, screenOf } from "~/features/terminal/lib/cell-size";
import { type LineText, lineTextAt } from "~/features/terminal/lib/line-text";
import { pathsIn } from "~/features/terminal/lib/path-link";
import {
  type WebLinkParts,
  webLinkParts,
} from "~/features/terminal/lib/web-link";
import type { OpenPath, PathTarget } from "~/hooks/use-open-path";
import { openOutside } from "~/lib/open-outside";

type CellPlace = { left: number; top: number; height: number };

type ShownLink =
  | (Omit<WebLinkParts, "href"> & { kind: "web" })
  | { kind: "path"; written: string; target: PathTarget };

export type HoveredLink = ShownLink & { place: CellPlace; opensWith: string };

type PathLinks = Pick<OpenPath, "root" | "open">;

export type LinkCallbacks = {
  onLinkHover(link: HoveredLink | undefined): void;
  pathLinks(): PathLinks | null;
};

type LinkSetup = { callbacks: LinkCallbacks; platform: string | null };

type FoundLink = {
  range: IBufferRange;
  text: string;
  shown: ShownLink;
  open: () => void;
};

type RuledLink = ILink & Required<Pick<ILink, "hover" | "leave">>;

type LinkRule = {
  link: (found: FoundLink) => RuledLink;
  leave: () => void;
  takePress: (press: MouseEvent) => boolean;
};

type HandlerArguments = Parameters<ILinkHandler["activate"]>;

const WEB_ADDRESS =
  /https?:\/\/[^\s"'!*(){}|\\^<>`]*[^\s"':,.!?{}|\\^~[\]`()<>]/giu;

function opensLink(click: MouseEvent, platform: string | null): boolean {
  return platform === "darwin" ? click.metaKey : click.ctrlKey;
}

function openingKeyOn(platform: string | null): string {
  return platform === "darwin" ? "⌘" : "Ctrl";
}

function placeOf(term: Terminal, start: IBufferCellPosition): CellPlace {
  const cell = cellSizeOf(term);
  return {
    left: (start.x - 1) * cell.width,
    top: (start.y - 1 - term.buffer.active.viewportY) * cell.height,
    height: cell.height,
  };
}

function linkRule(
  term: Terminal,
  { callbacks, platform }: LinkSetup,
): LinkRule {
  let hovered = false;
  let pressKept: boolean | undefined;
  const leave = (): void => {
    hovered = false;
    callbacks.onLinkHover(undefined);
  };
  return {
    leave,
    takePress: (press) => {
      pressKept =
        term.modes.mouseTrackingMode === "none"
          ? undefined
          : hovered && opensLink(press, platform);
      return pressKept === true;
    },
    link: ({ range, text, shown, open }) => ({
      range,
      text,
      activate: (click) => {
        if (pressKept ?? opensLink(click, platform)) {
          open();
        }
      },
      hover: () => {
        hovered = true;
        callbacks.onLinkHover({
          ...shown,
          place: placeOf(term, range.start),
          opensWith: openingKeyOn(platform),
        });
      },
      leave,
    }),
  };
}

function webLink(
  rule: LinkRule,
  { range, text }: { range: IBufferRange; text: string },
): RuledLink | undefined {
  const parts = webLinkParts(text);
  if (parts === undefined) {
    return undefined;
  }
  const { href, ...shown } = parts;
  return rule.link({
    range,
    text,
    shown: { kind: "web", ...shown },
    open: () => {
      openOutside(href);
    },
  });
}

function rangeOf(
  line: LineText,
  { start, end }: { start: number; end: number },
): IBufferRange {
  return { start: line.cellOf(start), end: line.cellOf(end - 1) };
}

function webLinksOn(term: Terminal, rule: LinkRule) {
  return (row: number): ILink[] => {
    const line = lineTextAt(term.buffer.active, row);
    return [...line.text.matchAll(WEB_ADDRESS)].flatMap((match) => {
      const range = rangeOf(line, {
        start: match.index,
        end: match.index + match[0].length,
      });
      return webLink(rule, { range, text: match[0] }) ?? [];
    });
  };
}

function pathLinksOn(
  { term, callbacks }: { term: Terminal; callbacks: LinkCallbacks },
  rule: LinkRule,
) {
  return (row: number): ILink[] => {
    const root = callbacks.pathLinks()?.root ?? null;
    if (root === null) {
      return [];
    }
    const line = lineTextAt(term.buffer.active, row);
    return pathsIn(line.text, root).map((found) =>
      rule.link({
        range: rangeOf(line, found),
        text: found.written,
        shown: { kind: "path", written: found.written, target: found.target },
        open: () => {
          callbacks.pathLinks()?.open(found.target);
        },
      }),
    );
  };
}

function providing(links: (row: number) => ILink[]): ILinkProvider {
  return {
    provideLinks: (row, found) => {
      const given = links(row);
      found(given.length > 0 ? given : undefined);
    },
  };
}

function keepOpeningPresses(term: Terminal, rule: LinkRule): IDisposable {
  const screen = screenOf(term);
  const onMouseDown = (press: MouseEvent): void => {
    if (!rule.takePress(press)) {
      return;
    }
    press.preventDefault();
    press.stopPropagation();
    term.focus();
  };
  screen?.addEventListener("mousedown", onMouseDown);
  return {
    dispose: () => {
      screen?.removeEventListener("mousedown", onMouseDown);
    },
  };
}

export function attachLinks(term: Terminal, setup: LinkSetup): IDisposable {
  const rule = linkRule(term, setup);
  term.options.linkHandler = {
    allowNonHttpProtocols: false,
    activate: (...[click, text, range]: HandlerArguments) => {
      webLink(rule, { range, text })?.activate(click, text);
    },
    hover: (...[event, text, range]: HandlerArguments) => {
      const link = webLink(rule, { range, text });
      if (link === undefined) {
        rule.leave();
      } else {
        link.hover(event, text);
      }
    },
    leave: rule.leave,
  };
  const attached = [
    keepOpeningPresses(term, rule),
    term.registerLinkProvider(providing(webLinksOn(term, rule))),
    term.registerLinkProvider(
      providing(pathLinksOn({ term, callbacks: setup.callbacks }, rule)),
    ),
  ];
  return {
    dispose: () => {
      for (const part of attached) part.dispose();
    },
  };
}
