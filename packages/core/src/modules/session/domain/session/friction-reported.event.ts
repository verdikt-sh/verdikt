export interface ReportedFriction {
  taskId: string;
  sessionId: string;
  sentence: string;
  reportedAt: Date;
  model: string;
  claudeCodeVersion: string | null;
}

export class FrictionReportedEvent {
  public constructor(public readonly friction: ReportedFriction) {}
}
