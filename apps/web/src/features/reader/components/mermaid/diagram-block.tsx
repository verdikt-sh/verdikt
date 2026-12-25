import "~/features/reader/components/mermaid/diagram.css";
import { Maximize2, TriangleAlert } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { DiagramOverlay } from "~/features/reader/components/mermaid/diagram-overlay";
import { DiagramSource } from "~/features/reader/components/mermaid/diagram-source";
import { DiagramSvg } from "~/features/reader/components/mermaid/diagram-svg";
import { SourceToggle } from "~/features/reader/components/mermaid/source-toggle";
import { useDiagram } from "~/features/reader/hooks/use-diagram";
import type { ColouredPart } from "~/features/reader/lib/engine/engine-protocol";
import type { Block } from "~/features/reader/lib/markdown/block";
import type {
  DiagramResult,
  Drawing,
  Failure,
  FailureReason,
  FaultDetail,
} from "~/features/reader/lib/mermaid/diagram-engine";
import {
  type DiagramFace,
  useDiagramFace,
} from "~/features/reader/stores/diagram-faces";
import { usePageTheme } from "~/hooks/use-page-theme";
import { formatCount } from "~/lib/format";
import { MESSAGES, messageOf } from "~/lib/messages";
import type { PageCode } from "~/lib/page-messages";

type DiagramBlockProps = {
  block: Extract<Block, { kind: "diagram" }>;
  part: ColouredPart;
  name: string;
};

type BarProps = {
  part: ColouredPart;
  onOpen: () => void;
  opener: (button: HTMLButtonElement | null) => void;
};

type Overlay = {
  open: boolean;
  setOpen: (open: boolean) => void;
  drawing: Drawing | null;
};

type DiagramView =
  | { state: "waiting" }
  | { state: "drawn"; drawing: Drawing }
  | { state: "source"; drawing: Drawing }
  | { state: "invalid"; failure: Failure };

type DiagramState = DiagramView["state"];

type PlainKind = Exclude<
  FaultDetail["kind"],
  "unexpected" | "unknown-type" | "said"
>;

const LOOKS: Readonly<
  Record<DiagramState, { tone: "default" | "code"; busy: true | undefined }>
> = {
  waiting: { tone: "default", busy: true },
  drawn: { tone: "default", busy: undefined },
  source: { tone: "code", busy: undefined },
  invalid: { tone: "code", busy: undefined },
};

const REASONS: Readonly<Record<FailureReason, PageCode | null>> = {
  syntax: null,
  "loads-url": "READER.DIAGRAM_LOADS_URL",
  "too-large": "READER.DIAGRAM_TOO_LARGE",
  "not-loaded": "READER.DIAGRAM_ENGINE_NOT_LOADED",
};

const PLAIN_FAULTS: Readonly<Record<PlainKind, PageCode>> = {
  "ends-early": "READER.DIAGRAM_ENDS_EARLY",
  "line-ends-early": "READER.DIAGRAM_LINE_ENDS_EARLY",
  unrecognised: "READER.DIAGRAM_UNRECOGNISED",
  empty: "READER.DIAGRAM_EMPTY",
};

function viewOf(result: DiagramResult | null, face: DiagramFace): DiagramView {
  switch (result?.status) {
    case undefined: {
      return { state: "waiting" };
    }
    case "failed": {
      return { state: "invalid", failure: result };
    }
    case "drawn": {
      return { state: face, drawing: result };
    }
  }
}

function Quoted({
  code,
  placeholder,
  quoted,
}: {
  code: PageCode;
  placeholder: string;
  quoted: string;
}) {
  const [before, after] = MESSAGES[code].text.split(`{${placeholder}}`);
  return (
    <>
      {before}
      <code>{quoted}</code>
      {after}
    </>
  );
}

function Fault({ detail }: { detail: FaultDetail }) {
  switch (detail.kind) {
    case "unexpected": {
      return (
        <Quoted
          code="READER.DIAGRAM_UNEXPECTED"
          placeholder="text"
          quoted={detail.text}
        />
      );
    }
    case "unknown-type": {
      return (
        <Quoted
          code="READER.DIAGRAM_UNKNOWN_TYPE"
          placeholder="type"
          quoted={detail.type}
        />
      );
    }
    case "said": {
      return detail.text;
    }
    case "ends-early":
    case "line-ends-early":
    case "unrecognised":
    case "empty": {
      return messageOf(PLAIN_FAULTS[detail.kind]).text;
    }
  }
}

function sayingOf(failure: Failure): ReactNode {
  if (failure.detail !== null) return <Fault detail={failure.detail} />;
  const reason = REASONS[failure.reason];
  return reason === null ? null : messageOf(reason).text;
}

function Why({ failure }: { failure: Failure }) {
  const saying = sayingOf(failure);
  if (saying === null) return null;
  const at =
    failure.line === null
      ? null
      : messageOf("READER.DIAGRAM_AT_LINE", {
          line: formatCount(failure.line),
        }).text;
  return (
    <>
      {" "}
      {at === null ? null : `${at} `}
      {saying}
    </>
  );
}

function NotDrawn({
  code,
  part,
  failure,
}: {
  code: string;
  part: ColouredPart;
  failure: Failure;
}) {
  return (
    <>
      <DiagramSource code={code} part={part} badLine={failure.line} />
      <p role="alert" data-diagram-caption="" className="text-row-muted">
        <TriangleAlert aria-hidden="true" />
        <span>
          <strong className="font-medium text-foreground">
            {messageOf("READER.DIAGRAM_NOT_DRAWN").text}
          </strong>
          <Why failure={failure} />
        </span>
      </p>
    </>
  );
}

function Bar({ part, onOpen, opener }: BarProps) {
  return (
    <div data-diagram-bar="">
      <Button
        ref={opener}
        variant="ghost-muted"
        size="icon-xs"
        aria-label="Open the diagram"
        title="Open the diagram"
        onClick={onOpen}
      >
        <Maximize2 aria-hidden="true" />
      </Button>
      <SourceToggle part={part} size="xs" />
    </div>
  );
}

function Face({
  view,
  block,
  part,
  label,
  onOpen,
}: Omit<DiagramBlockProps, "name"> & {
  view: DiagramView;
  label: string;
  onOpen: () => void;
}) {
  switch (view.state) {
    case "waiting": {
      return <div data-diagram-waiting="" />;
    }
    case "invalid": {
      return <NotDrawn code={block.code} part={part} failure={view.failure} />;
    }
    case "source": {
      return <DiagramSource code={block.code} part={part} badLine={null} />;
    }
    case "drawn": {
      return (
        <>
          <DiagramSvg drawing={view.drawing} label={label} />
          <Button
            variant="cover"
            size="cover"
            aria-hidden="true"
            tabIndex={-1}
            onClick={onOpen}
          />
        </>
      );
    }
  }
}

function lastGoodDrawing(
  result: DiagramResult | null,
  kept: Drawing | null,
): Drawing | null {
  if (result === null) return kept;
  return result.status === "drawn" ? result : null;
}

function useOverlay(result: DiagramResult | null): Overlay {
  const [open, setOpen] = useState(false);
  const [kept, setKept] = useState<Drawing | null>(null);
  const drawing = lastGoodDrawing(result, kept);
  if (drawing !== kept) setKept(drawing);
  if (drawing === null && open) setOpen(false);
  return { open, setOpen, drawing };
}

export function DiagramBlock({ block, part, name }: DiagramBlockProps) {
  const theme = usePageTheme();
  const result = useDiagram(block.code, theme);
  const [face] = useDiagramFace(part);
  const overlay = useOverlay(result);
  const [opener, setOpener] = useState<HTMLButtonElement | null>(null);
  const view = viewOf(result, face);
  const { tone, busy } = LOOKS[view.state];
  const label = `Diagram ${formatCount(block.number)}`;
  const onOpen = () => {
    overlay.setOpen(true);
  };

  return (
    <Card
      size="figure"
      tone={tone}
      edge="border"
      data-diagram={view.state}
      aria-busy={busy}
    >
      {view.state === "drawn" || view.state === "source" ? (
        <Bar part={part} onOpen={onOpen} opener={setOpener} />
      ) : null}
      {overlay.drawing === null ? null : (
        <DiagramOverlay
          open={overlay.open}
          onOpenChange={overlay.setOpen}
          drawing={overlay.drawing}
          code={block.code}
          label={label}
          part={part}
          name={name}
          returnFocusTo={opener}
        />
      )}
      <Face
        view={view}
        block={block}
        part={part}
        label={label}
        onOpen={onOpen}
      />
    </Card>
  );
}
