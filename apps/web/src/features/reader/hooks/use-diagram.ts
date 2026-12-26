import { useEffect, useState } from "react";

import type {
  DiagramRequest,
  DiagramResult,
} from "~/features/reader/lib/mermaid/diagram-engine";
import { diagramEngine } from "~/features/reader/lib/mermaid/page-diagram-engine";

type Settled = DiagramRequest & { result: DiagramResult };

const CALM_MS = 120;

export function useDiagram(
  source: string,
  theme: string,
): DiagramResult | null {
  const [settled, setSettled] = useState<Settled | null>(null);
  const known = diagramEngine().known({ source, theme });

  useEffect(() => {
    if (known !== null) return;
    const giveUp = new AbortController();
    const calm = window.setTimeout(() => {
      void diagramEngine()
        .draw({ source, theme }, giveUp.signal)
        .then((result) => {
          if (result !== null && !giveUp.signal.aborted) {
            setSettled({ source, theme, result });
          }
        });
    }, CALM_MS);
    return () => {
      giveUp.abort();
      window.clearTimeout(calm);
    };
  }, [source, theme, known]);

  if (known !== null) return known;
  if (settled?.source !== source) {
    return diagramEngine().lastOf(source);
  }
  return settled.result;
}
