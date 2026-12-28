export const AUTH_SECRET_REPOSITORY = Symbol("AUTH_SECRET_REPOSITORY");

export interface AuthSecretRepositoryPort {
  ensure(candidate: { value: string; at: Date }): Promise<string>;
}
