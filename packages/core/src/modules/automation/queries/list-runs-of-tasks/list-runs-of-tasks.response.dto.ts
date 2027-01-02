export interface RunOfTaskResponseDto {
  taskId: string;
  occurrenceId: string;
  automationId: string;
  automationName: string;
  eventTitle: string | null;
  namedAt: Date;
  automationRemoved: boolean;
}
