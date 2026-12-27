import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import { STEP_DONE_MARKER } from "@repo/core/modules/flow/domain/flow/flow.catalog";

export interface StepDoneMarkerProps {
  message: string | null;
}

type Container = "quote" | { itemWidth: number };

interface OpenBlocks {
  containers: readonly Container[];
  fence: string | null;
  paragraph: boolean;
  isEmptyItem: boolean;
}

interface Opened {
  containers: readonly Container[];
  content: string;
}

const TAB_WIDTH = 4;
const CODE_INDENT = /^ {4}/u;
const QUOTE = /^ {0,3}> ?/u;
const LIST_ITEM =
  /^(?<marker> {0,3}(?:[-+*]|(?<number>\d{1,9})[.)]))(?<gap> +|$)/u;
const WIDEST_GAP = 4;
const DEEPEST = 100;
const THEMATIC_BREAK = /^ {0,3}([-*_])(?: *\1){2,} *$/u;
const HEADING = /^ {0,3}#{1,6}(?: |$)/u;
const HEADING_UNDERLINE = /^ {0,3}(?:=+|-+) *$/u;
const FENCE = /^ {0,3}(?<marks>`{3,}|~{3,})(?<rest>.*)$/u;

function withoutTabs(line: string): string {
  let text = "";
  for (const [index, part] of line.split("\t").entries()) {
    text +=
      index === 0
        ? part
        : " ".repeat(TAB_WIDTH - (text.length % TAB_WIDTH)) + part;
  }
  return text;
}

function isBlank(line: string): boolean {
  return line.trim() === "";
}

function contentIn(container: Container, line: string): string | null {
  if (container === "quote") {
    return QUOTE.test(line) ? line.replace(QUOTE, "") : null;
  }
  const indent = line.slice(0, container.itemWidth);
  return isBlank(indent) &&
    (indent.length === container.itemWidth || isBlank(line))
    ? line.slice(container.itemWidth)
    : null;
}

function continued(containers: readonly Container[], line: string): Opened {
  let content = line;
  for (const [depth, container] of containers.entries()) {
    const inside = contentIn(container, content);
    if (inside === null) {
      return { containers: containers.slice(0, depth), content };
    }
    content = inside;
  }
  return { containers, content };
}

function itemOpenedBy(
  content: string,
  inParagraph: boolean,
): { itemWidth: number } | null {
  const {
    marker,
    number = "1",
    gap = "",
  } = LIST_ITEM.exec(content)?.groups ?? {};
  if (marker === undefined || THEMATIC_BREAK.test(content)) {
    return null;
  }
  const isEmpty = isBlank(content.slice(marker.length));
  if (inParagraph && (isEmpty || Number(number) !== 1)) {
    return null;
  }
  const width = isEmpty || gap.length > WIDEST_GAP ? 1 : gap.length;
  return { itemWidth: marker.length + width };
}

function opened(start: Opened, inParagraph: boolean): Opened {
  const containers = [...start.containers];
  let { content } = start;
  let interrupts = inParagraph;
  for (;;) {
    const container: Container | null = QUOTE.test(content)
      ? "quote"
      : itemOpenedBy(content, interrupts);
    if (container === null || containers.length >= DEEPEST) {
      return { containers, content };
    }
    containers.push(container);
    content =
      container === "quote"
        ? content.replace(QUOTE, "")
        : content.slice(container.itemWidth);
    interrupts = false;
  }
}

function fenceOpenedBy(content: string): string | null {
  const { marks = "", rest = "" } = FENCE.exec(content)?.groups ?? {};
  const isInlineCode = marks.startsWith("`") && rest.includes("`");
  return marks === "" || isInlineCode ? null : marks;
}

function closes(content: string, fence: string): boolean {
  const { marks = "", rest = "" } = FENCE.exec(content)?.groups ?? {};
  return marks.startsWith(fence) && isBlank(rest);
}

function isParagraph(
  content: string,
  { inParagraph, isLazy }: { inParagraph: boolean; isLazy: boolean },
): boolean {
  if (
    isBlank(content) ||
    HEADING.test(content) ||
    THEMATIC_BREAK.test(content)
  ) {
    return false;
  }
  if (!inParagraph) {
    return !CODE_INDENT.test(content);
  }
  return isLazy || !HEADING_UNDERLINE.test(content);
}

function blocksAfter(line: string, open: OpenBlocks): OpenBlocks {
  if (open.isEmptyItem && isBlank(line)) {
    return {
      ...open,
      containers: open.containers.slice(0, -1),
      isEmptyItem: false,
    };
  }
  const kept = continued(open.containers, line);
  const isInside = kept.containers.length === open.containers.length;
  if (open.fence !== null && isInside) {
    return closes(kept.content, open.fence) ? { ...open, fence: null } : open;
  }
  const next = opened(kept, open.paragraph && isInside);
  const fence = fenceOpenedBy(next.content);
  const inParagraph =
    open.paragraph && next.containers.length === kept.containers.length;
  const paragraph =
    fence === null &&
    isParagraph(next.content, { inParagraph, isLazy: !isInside });
  return {
    containers: inParagraph && paragraph ? open.containers : next.containers,
    fence,
    paragraph,
    isEmptyItem:
      isBlank(next.content) &&
      next.containers.length > kept.containers.length &&
      next.containers.at(-1) !== "quote",
  };
}

export class StepDoneMarkerVO extends ValueObject<StepDoneMarkerProps> {
  public isSignalled(): boolean {
    let open: OpenBlocks = {
      containers: [],
      fence: null,
      paragraph: false,
      isEmptyItem: false,
    };
    let signalled = false;
    for (const line of (this.props.message ?? "").split(/\r?\n/u)) {
      open = blocksAfter(withoutTabs(line), open);
      if (!isBlank(line)) {
        signalled =
          line.trim() === STEP_DONE_MARKER &&
          open.fence === null &&
          open.paragraph;
      }
    }
    return signalled;
  }

  public withoutMarker(): string {
    const message = this.props.message ?? "";
    return this.isSignalled()
      ? message.slice(0, message.lastIndexOf(STEP_DONE_MARKER)).trimEnd()
      : message;
  }

  protected validate(): void {
    return undefined;
  }
}
