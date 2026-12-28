export const LOAD_FIGURES_REPOSITORY = Symbol("LOAD_FIGURES_REPOSITORY");

export interface LoadFilters {
  since: Date;
  memberId: string | null;
}

export interface LoadOfSubjects extends LoadFilters {
  names: readonly string[];
}

export interface LoadFigures {
  key: string;
  hours: number;
  cpuMedian: number;
  cpuPeak: number;
  memoryPeak: number;
  lastHour: Date;
}

export interface LoadFiguresRepositoryPort {
  lastHours(): Promise<Map<string, Date>>;
  taskIds(filters: LoadFilters): Promise<string[]>;
  ofTasks(load: LoadOfSubjects): Promise<LoadFigures[]>;
  ofRepos(load: LoadOfSubjects): Promise<LoadFigures[]>;
  byVersion(load: LoadOfSubjects): Promise<LoadFigures[]>;
  byCommit(load: LoadOfSubjects): Promise<LoadFigures[]>;
}
