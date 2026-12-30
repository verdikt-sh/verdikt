import { Inject, Injectable } from "@nestjs/common";

import {
  LOAD_FIGURES_REPOSITORY,
  type LoadFigures,
  type LoadFilters,
  type LoadOfRepos,
  type LoadOfSubjects,
  type LoadFiguresRepositoryPort,
} from "~/load/database/load-figures.repository.port";
import {
  LOAD_SHARING_REPOSITORY,
  type DeviceLoadSharing,
  type LoadSharingRepositoryPort,
} from "~/load/database/load-sharing.repository.port";

export type { LoadFigures } from "~/load/database/load-figures.repository.port";

@Injectable()
export class LoadService {
  public constructor(
    @Inject(LOAD_SHARING_REPOSITORY)
    private readonly sharing: LoadSharingRepositoryPort,
    @Inject(LOAD_FIGURES_REPOSITORY)
    private readonly figures: LoadFiguresRepositoryPort,
  ) {}

  public deviceSharing(): Promise<DeviceLoadSharing[]> {
    return this.sharing.all();
  }

  public lastHours(): Promise<Map<string, Date>> {
    return this.figures.lastHours();
  }

  public taskIds(filters: LoadFilters): Promise<string[]> {
    return this.figures.taskIds(filters);
  }

  public ofTasks(load: LoadOfSubjects): Promise<LoadFigures[]> {
    return this.figures.ofTasks(load);
  }

  public ofRepos(load: LoadOfRepos): Promise<LoadFigures[]> {
    return this.figures.ofRepos(load);
  }

  public byVersion(load: LoadOfRepos): Promise<LoadFigures[]> {
    return this.figures.byVersion(load);
  }

  public byCommit(load: LoadOfSubjects): Promise<LoadFigures[]> {
    return this.figures.byCommit(load);
  }
}
