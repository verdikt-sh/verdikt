export interface PickUpRepoResponseDto {
  repo: { id: string; name: string } | null;
  settled: boolean;
}
