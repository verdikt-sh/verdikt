import { Injectable } from "@nestjs/common";

import {
  type LoadFigures,
  LoadFiguresRepository,
  type LoadFilters,
  type LoadOfSubjects,
} from "~/load/database/load-figures.repository";
import {
  type DeviceLoadSharing,
  LoadSharingRepository,
} from "~/load/database/load-sharing.repository";

export type { LoadFigures } from "~/load/database/load-figures.repository";

@Injectable()
export class LoadService {
  public constructor(
    private readonly sharing: LoadSharingRepository,
    private readonly figures: LoadFiguresRepository,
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

  public ofRepos(load: LoadOfSubjects): Promise<LoadFigures[]> {
    return this.figures.ofRepos(load);
  }

  public byVersion(load: LoadOfSubjects): Promise<LoadFigures[]> {
    return this.figures.byVersion(load);
  }

  public byCommit(load: LoadOfSubjects): Promise<LoadFigures[]> {
    return this.figures.byCommit(load);
  }
}
