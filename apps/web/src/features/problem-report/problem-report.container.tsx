import type { ProblemReportAsk } from "@repo/sdk/electron-bridge";
import { useParams, useRouter } from "@tanstack/react-router";
import { useEffect, useEffectEvent } from "react";

import { useGatherDiagnostics } from "~/features/problem-report/api/problem-report.queries";
import { focusedElement } from "~/features/problem-report/lib/focused-element";
import {
  useProblemReportActions,
  useReportOpening,
  useReportStep,
} from "~/hooks/use-problem-report";
import { writeClipboard } from "~/lib/clipboard";
import { onProblemReportAsk } from "~/lib/host";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";
import { notify, notifyFailure } from "~/lib/notify";
import {
  FROM_NOWHERE,
  onPageAsk,
  type ReportOpening,
} from "~/lib/problem-report-ask";

const ReportFlow = loadedComponent(
  loadedCode(
    () =>
      import("~/features/problem-report/components/report-flow").then(
        (module) => module.ReportFlow,
      ),
    "problem report",
  ),
);

export function ProblemReportContainer() {
  const router = useRouter();
  const gatherDiagnostics = useGatherDiagnostics();
  const sessionId = useParams({
    strict: false,
    select: (params) => params.sessionId ?? null,
  });

  const step = useReportStep();
  const opening = useReportOpening();
  const { open } = useProblemReportActions();
  const screenShown = () => router.state.matches.at(-1)?.fullPath ?? "unknown";

  const copyDiagnostics = async () => {
    const diagnostics = await gatherDiagnostics({
      sessionId,
      failure: null,
      screen: screenShown(),
    }).catch(() => null);
    const copied =
      diagnostics !== null &&
      (await writeClipboard({ text: diagnostics.text, html: null }));
    if (copied) {
      notify("DIAGNOSTICS.COPIED");
    } else {
      notifyFailure(null, "DIAGNOSTICS.NOT_COPIED");
    }
  };

  const answer = useEffectEvent(
    (ask: ProblemReportAsk, from: ReportOpening) => {
      switch (ask) {
        case "copy-diagnostics":
          void copyDiagnostics();
          return;
        case "report":
          open({
            ...from,
            sessionId: from.sessionId ?? sessionId,
            opener: from.opener ?? focusedElement(),
            screen: screenShown(),
          });
          return;
      }
    },
  );

  useEffect(() => {
    const stops = [
      onProblemReportAsk((ask) => {
        answer(ask, FROM_NOWHERE);
      }),
      onPageAsk((ask, from) => {
        answer(ask, from);
      }),
    ];
    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  }, []);

  return step === "closed" ? null : <ReportFlow key={opening} />;
}
