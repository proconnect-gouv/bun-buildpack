import { expect, test } from "bun:test";
import { highest_matching_version, requested_versions } from "./versions.ts";

test("bun comes from packageManager before engines.bun, without its hash suffix", () => {
  expect([
    requested_versions({
      engines: { bun: "^1.1.0", node: "20.x" },
      packageManager: "bun@1.4.4+sha512.c0ffee",
    }),
    requested_versions({
      engines: { bun: "^1.1.0" },
      packageManager: "pnpm@9.0.0",
    }),
    requested_versions({}),
  ]).toEqual([
    { bun: "1.4.4", node: "20.x" },
    { bun: "^1.1.0", node: undefined },
    { bun: undefined, node: undefined },
  ]);
});

test("a range resolves to its newest stable release", () => {
  const available = ["1.0.0", "1.1.0", "1.4.5", "1.5.0-canary.1", "2.0.0"];
  expect(
    ["^1.1.0", "1.0.0", "1.0.x || 2", "^3"].map((range) =>
      highest_matching_version({ available, range }),
    ),
  ).toEqual(["1.4.5", "1.0.0", "2.0.0", undefined]);
});
