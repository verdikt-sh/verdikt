export interface ReportedFailure {
  code: string;
  requestId: string | null;
  procedure: string | null;
  at: string;
}

export interface AgentVersion {
  label: string;
  version: string;
}

export interface DiagnosticsVersions {
  app: string;
  channel: string;
  os: string;
  machine: string;
  agents: readonly AgentVersion[];
  server: string;
}

export interface DiagnosticsEvent {
  at: string;
  event: string;
  status: string;
}

export interface RecentAction {
  at: string;
  kind: string;
  name: string;
}

export interface LogEntry {
  at: string;
  level: string;
  service: string;
  message: string;
  procedure: string | null;
  requestId: string | null;
  errorType: string | null;
  errorCode: string | null;
  details: Readonly<Record<string, string>>;
}

export interface DiagnosticsFields {
  versions: DiagnosticsVersions | null;
  screen: string;
  failure: ReportedFailure | null;
  session: readonly DiagnosticsEvent[] | "not-on-screen" | null;
  environment: readonly string[] | null;
  actions: readonly RecentAction[] | "left-out" | null;
  logs: readonly LogEntry[] | null;
}
