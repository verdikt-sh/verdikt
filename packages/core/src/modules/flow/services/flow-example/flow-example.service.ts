import { Inject, Injectable } from "@nestjs/common";
import {
  ABSENT_DIGEST,
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { FLOW_EXAMPLES } from "@repo/core/modules/flow/domain/flow-example/flow-example.catalog";
import type { FlowExample } from "@repo/core/modules/flow/domain/flow-example/flow-example.types";
import {
  FlowFileNotCreatedException,
  FlowNameTakenException,
  FlowNotFoundException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import {
  FlowNewPlaceService,
  type NewFlowPlace,
} from "@repo/core/modules/flow/services/flow-new-place/flow-new-place.service";

export interface FlowExampleRef {
  repoId: string;
  name: string;
}

export interface FlowExampleView {
  name: string;
  description: string;
  taken: boolean;
  files: { path: string; exists: boolean }[];
}

@Injectable()
export class FlowExampleService {
  public constructor(
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly places: FlowNewPlaceService,
  ) {}

  public listed(repoId: string): Promise<FlowExampleView[]> {
    return Promise.all(
      FLOW_EXAMPLES.map(async (example) => {
        const place = await this.placeOf(repoId, example);
        return {
          name: example.name,
          description: example.description,
          taken: place.taken,
          files: await Promise.all(
            example.files.map(async ({ path }) => ({
              path,
              exists:
                (await this.disk.digestOf({ place: place.dir, path })) !==
                ABSENT_DIGEST,
            })),
          ),
        };
      }),
    );
  }

  public async add({ repoId, name }: FlowExampleRef): Promise<{ id: string }> {
    const example = FLOW_EXAMPLES.find((known) => known.name === name) ?? null;
    if (example === null) {
      throw new FlowNotFoundException("no example has this name", {
        metadata: { name },
      });
    }
    const place = await this.placeOf(repoId, example);
    if (place.taken) {
      throw new FlowNameTakenException("a flow already has this name here", {
        metadata: { id: place.id },
      });
    }
    for (const { path, text } of example.files) {
      const at = { place: place.dir, path };
      const isWritten = await this.disk.createFile({ ...at, text });
      if (!isWritten && (await this.disk.digestOf(at)) === ABSENT_DIGEST) {
        throw new FlowFileNotCreatedException(
          "a file of the example could not be written",
          { metadata: { path } },
        );
      }
    }
    return { id: place.id };
  }

  private placeOf(
    repoId: string,
    { name }: FlowExample,
  ): Promise<NewFlowPlace> {
    return this.places.placeOf({
      repoId,
      level: "project",
      name,
      file: `${name}.yaml`,
    });
  }
}
