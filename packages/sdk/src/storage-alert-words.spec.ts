import { expect, it } from "vitest";

import { storageAlertWords } from "./storage-alert-words.js";

it.each([
  {
    alert: { subject: "conversations", percent: 85, fullInDays: 13 },
    title: "Conversations are at 850 per mille of their limit",
    deadline: "they reach it in 13 days",
    consequence: "Past it, the oldest are deleted to make room.",
  },
  {
    alert: { subject: "comments", percent: 85, fullInDays: 1 },
    title: "Comments are at 850 per mille of their limit",
    deadline: "they reach it in 1 day",
    consequence: "Past it, the oldest are deleted to make room.",
  },
  {
    alert: { subject: "skill-uses", percent: 85, fullInDays: null },
    title: "Skill and flow uses are at 850 per mille of their limit",
    deadline: null,
    consequence: "Past it, the oldest are deleted to make room.",
  },
  {
    alert: { subject: "documents", percent: 100, fullInDays: 0 },
    title: "Documents are at 1000 per mille of their limit",
    deadline: null,
    consequence: "The oldest are deleted to make room.",
  },
  {
    alert: { subject: "load", percent: 85, fullInDays: 9 },
    title: "Load history is at 850 per mille of its limit",
    deadline: "it reaches its limit in 9 days",
    consequence: "Past it, the oldest data is deleted to make room.",
  },
  {
    alert: { subject: "a-later-kind", percent: 81, fullInDays: null },
    title: "Storage is at 810 per mille of its limit",
    deadline: null,
    consequence: "Past it, the oldest data is deleted to make room.",
  },
  {
    alert: {
      subject: "documents",
      percent: 85,
      fullInDays: 13,
      whenFull: "stop" as const,
    },
    title: "Documents are at 850 per mille of their limit",
    deadline: "they reach it in 13 days",
    consequence: "Past it, nothing more is sent until there is room.",
  },
  {
    alert: {
      subject: "load",
      percent: 100,
      fullInDays: 0,
      whenFull: "stop" as const,
    },
    title: "Load history is at 1000 per mille of its limit",
    deadline: null,
    consequence: "Nothing more is sent until there is room.",
  },
  {
    alert: {
      subject: "documents",
      percent: 85,
      fullInDays: null,
      whenFull: "delete" as const,
    },
    title: "Documents are at 850 per mille of their limit",
    deadline: null,
    consequence: "Past it, the oldest are deleted to make room.",
  },
  {
    alert: {
      subject: "total",
      percent: 85,
      fullInDays: 1,
      whenFull: "delete" as const,
    },
    title: "The organization is at 850 per mille of its storage limit",
    deadline: "it reaches its limit in 1 day",
    consequence: "Past it, the oldest data is deleted to make room.",
  },
  {
    alert: { subject: "total", percent: 104, fullInDays: 0 },
    title: "The organization is at 1040 per mille of its storage limit",
    deadline: null,
    consequence: "The oldest data is deleted to make room.",
  },
  {
    alert: {
      subject: "total",
      percent: 120,
      fullInDays: 0,
      whenFull: "stop" as const,
    },
    title: "The organization is at 1200 per mille of its storage limit",
    deadline: null,
    consequence:
      "Nothing more is sent until there is room: deleting the oldest would not be enough.",
  },
  {
    alert: { subject: "disk", percent: 90, fullInDays: 3 },
    title: "The server's disk is 900 per mille full",
    deadline: "it fills up in 3 days",
    consequence: "Once it is full, the server cannot save anything more.",
  },
  {
    alert: { subject: "disk", percent: 100, fullInDays: 0 },
    title: "The server's disk is 1000 per mille full",
    deadline: null,
    consequence: "The server cannot save anything more until there is room.",
  },
])("says what runs out of storage, for $alert", ({ alert, ...words }) => {
  expect(
    storageAlertWords(
      { whenFull: "delete", ...alert },
      (ratio) => `${Math.round(ratio * 1_000)} per mille`,
    ),
  ).toEqual(words);
});
