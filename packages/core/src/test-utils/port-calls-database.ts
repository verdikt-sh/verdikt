import {
  type CompiledQuery,
  type DatabaseConnection,
  type DatabaseIntrospector,
  type Dialect,
  type DialectAdapter,
  type Driver,
  type Kysely,
  type QueryCompiler,
  type QueryResult,
  SqliteAdapter,
  type TransactionSettings,
} from "kysely";

export interface DatabaseGate {
  pass: <Result>(
    name: string,
    run: (statements: string[]) => Promise<Result>,
  ) => Promise<Result>;
  opened: (driver: Driver) => void;
}

const STATEMENT =
  /^\s*(?:(?<select>select|with)\b[\s\S]*?\bfrom|insert(?: or \w+)? into|update|delete from)\s+"(?<table>\w+)"/iu;

export function statementOf(text: string): string {
  const verb = /^\s*(?<verb>\w+)/u.exec(text)?.groups?.verb ?? "statement";
  const table = STATEMENT.exec(text)?.groups?.table;
  return [verb.toLowerCase(), ...(table === undefined ? [] : [table])].join(
    " ",
  );
}

class Turns {
  #last: Promise<void> = Promise.resolve();

  public async take(): Promise<() => void> {
    const previous = this.#last;
    const ended = Promise.withResolvers<void>();
    this.#last = ended.promise;
    await previous;
    return ended.resolve;
  }
}

class GatedConnection implements DatabaseConnection {
  #held: {
    connection: DatabaseConnection;
    statements: string[];
    release: () => void;
  } | null = null;

  public constructor(
    private readonly inner: Driver,
    private readonly gate: DatabaseGate,
    private readonly turns: Turns,
  ) {}

  public executeQuery<Row>(query: CompiledQuery): Promise<QueryResult<Row>> {
    if (this.#held !== null) {
      this.#held.statements.push(statementOf(query.sql));
      return this.#held.connection.executeQuery<Row>(query);
    }
    return this.gate.pass(statementOf(query.sql), async () => {
      const release = await this.turns.take();
      try {
        const connection = await this.inner.acquireConnection();
        return await connection.executeQuery<Row>(query);
      } finally {
        release();
      }
    });
  }

  public async *streamQuery<Row>(
    query: CompiledQuery,
    chunkSize: number,
  ): AsyncIterableIterator<QueryResult<Row>> {
    if (this.#held !== null) {
      yield* this.#held.connection.streamQuery<Row>(query, chunkSize);
      return;
    }
    const release = await this.gate.pass(statementOf(query.sql), () =>
      this.turns.take(),
    );
    try {
      const connection = await this.inner.acquireConnection();
      yield* connection.streamQuery<Row>(query, chunkSize);
    } finally {
      release();
    }
  }

  public begin(settings: TransactionSettings): Promise<void> {
    return this.gate.pass("transaction", async (statements) => {
      const release = await this.turns.take();
      try {
        const connection = await this.inner.acquireConnection();
        await this.inner.beginTransaction(connection, settings);
        this.#held = { connection, statements, release };
      } catch (error) {
        release();
        throw error;
      }
    });
  }

  public async end(
    finish: (connection: DatabaseConnection) => Promise<void>,
  ): Promise<void> {
    if (this.#held === null) return;
    await finish(this.#held.connection);
    this.drop();
  }

  public drop(): void {
    this.#held?.release();
    this.#held = null;
  }
}

function gated(connection: DatabaseConnection): GatedConnection {
  if (!(connection instanceof GatedConnection)) {
    throw new TypeError("the connection did not come from this driver");
  }
  return connection;
}

class GatedDriver implements Driver {
  readonly #turns = new Turns();

  public constructor(
    private readonly inner: Driver,
    private readonly gate: DatabaseGate,
  ) {}

  public init(): Promise<void> {
    return this.inner.init();
  }

  public acquireConnection(): Promise<DatabaseConnection> {
    return Promise.resolve(
      new GatedConnection(this.inner, this.gate, this.#turns),
    );
  }

  public beginTransaction(
    connection: DatabaseConnection,
    settings: TransactionSettings,
  ): Promise<void> {
    return gated(connection).begin(settings);
  }

  public commitTransaction(connection: DatabaseConnection): Promise<void> {
    return gated(connection).end((held) => this.inner.commitTransaction(held));
  }

  public rollbackTransaction(connection: DatabaseConnection): Promise<void> {
    return gated(connection).end((held) =>
      this.inner.rollbackTransaction(held),
    );
  }

  public releaseConnection(connection: DatabaseConnection): Promise<void> {
    gated(connection).drop();
    return Promise.resolve();
  }

  public destroy(): Promise<void> {
    return this.inner.destroy();
  }
}

class SharedSqliteAdapter extends SqliteAdapter {
  public override get supportsMultipleConnections(): boolean {
    return true;
  }
}

export function gatedDialect(inner: Dialect, gate: DatabaseGate): Dialect {
  return {
    createDriver: (): Driver => {
      const driver = new GatedDriver(inner.createDriver(), gate);
      gate.opened(driver);
      return driver;
    },
    createQueryCompiler: (): QueryCompiler => inner.createQueryCompiler(),
    createAdapter: (): DialectAdapter => new SharedSqliteAdapter(),
    createIntrospector: (db: Kysely<unknown>): DatabaseIntrospector =>
      inner.createIntrospector(db),
  };
}
