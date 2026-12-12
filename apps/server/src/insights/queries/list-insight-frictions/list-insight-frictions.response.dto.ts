export interface InsightFriction {
  id: string;
  sentence: string;
  taskTitle: string | null;
  repo: string;
  memberId: string;
  memberName: string | null;
  at: Date;
}

export interface ListInsightFrictionsResponseDto {
  total: number;
  rows: InsightFriction[];
}
