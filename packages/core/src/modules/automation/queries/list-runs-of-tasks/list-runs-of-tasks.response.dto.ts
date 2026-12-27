export interface RunOfTaskResponseDto {
  taskId: string;
  occurrenceId: string;
  automationId: string;
  automationName: string;
  namedAt: Date;
  automationRemoved: boolean;
}
