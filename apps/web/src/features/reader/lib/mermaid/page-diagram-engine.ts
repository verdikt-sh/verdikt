import type { MermaidConfig } from "mermaid";

import {
  lockedConfig,
  MERMAID_VERSION,
} from "~/features/reader/lib/mermaid/diagram-config";
import {
  createDiagramEngine,
  type DiagramEngine,
  type MermaidModule,
} from "~/features/reader/lib/mermaid/diagram-engine";
import { diagramTheme } from "~/features/reader/lib/mermaid/diagram-theme";
import { themeOfPage } from "~/lib/page-theme";
import { readColour } from "~/lib/token-colour";

const READING_COLUMN = "680px";
const AWAY = "-100000px";

let engine: DiagramEngine | null = null;
let host: HTMLElement | null = null;

function offscreenHost(): HTMLElement {
  if (host?.isConnected === true) return host;
  const element = document.createElement("div");
  element.setAttribute("aria-hidden", "true");
  element.dataset.diagramHost = "";
  element.style.position = "fixed";
  element.style.top = "0";
  element.style.left = AWAY;
  element.style.width = READING_COLUMN;
  element.style.visibility = "hidden";
  element.style.pointerEvents = "none";
  document.body.append(element);
  host = element;
  return element;
}

async function loadMermaid(): Promise<MermaidModule> {
  const { default: mermaid } = await import("mermaid");
  return mermaid;
}

function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function pageConfig(theme: string): MermaidConfig | null {
  if (themeOfPage() !== theme) return null;
  return lockedConfig(
    diagramTheme(getComputedStyle(document.documentElement), readColour),
  );
}

async function fontsAndATurn(): Promise<void> {
  await document.fonts.ready;
  await nextTask();
}

export function diagramEngine(): DiagramEngine {
  engine ??= createDiagramEngine({
    version: MERMAID_VERSION,
    load: loadMermaid,
    config: pageConfig,
    host: offscreenHost,
    settled: fontsAndATurn,
  });
  return engine;
}
