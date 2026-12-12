import { z } from "zod";

const foundIssueSchema = z.object({
  number: z.number().int().positive(),
  title: z.string(),
  url: z
    .string()
    .regex(
      /^https:\/\/github\.com\/verdikt-sh\/verdikt\/(?:issues|pull)\/\d+$/u,
    ),
  body: z.string(),
});

export const foundIssuesSchema = z.array(foundIssueSchema);
