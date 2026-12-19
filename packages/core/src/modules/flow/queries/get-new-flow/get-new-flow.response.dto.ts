export interface NewFlowResponseDto {
  id: string;
  name: string;
  path: string;
  request: string | null;
  taskId: string | null;
  sessionId: string | null;
}
