export interface FlowExampleFile {
  path: string;
  text: string;
}

export interface FlowExample {
  name: string;
  description: string;
  files: readonly FlowExampleFile[];
}
