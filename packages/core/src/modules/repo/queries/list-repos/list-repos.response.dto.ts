export interface ListReposRepoDto {
  id: string;
  name: string;
  firstName: string;
  root: string;
}

export interface ListReposResponseDto {
  repos: ListReposRepoDto[];
}
