import { $ } from "bun";
import { beforeAll, expect, test } from "bun:test";
import { cp, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const buildpack = join(import.meta.dir, "..");
const deploy_timeout = 300_000;
const stack =
  "scalingo/scalingo-24:v11@sha256:e776957927bce66f12cf838855fcf8c81042f06597598297429a712df699b898";

beforeAll(async () => {
  await $`docker pull --quiet ${stack}`;
}, 600_000);

const app = async (package_json: object) => {
  const dir = await mkdtemp(join(tmpdir(), "app-"));
  await cp(join(import.meta.dir, "app"), dir, { recursive: true });
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({
      dependencies: { ms: "2.1.3" },
      name: "app",
      ...package_json,
    }),
  );
  return dir;
};

const build = (dir: string) =>
  $`docker run ${[
    "--env=SOURCE_VERSION=c0ffee",
    "--env=STACK=scalingo-24",
    "--rm",
    `--volume=${buildpack}:/buildpack:ro`,
    `--volume=${dir}:/build`,
  ]} ${stack} bash -c ${"mkdir -p /tmp/cache /tmp/env && /buildpack/bin/compile /build /tmp/cache /tmp/env"}`;

const run = ({
  dir,
  env = {},
  script,
}: {
  dir: string;
  env?: object;
  script: string;
}) =>
  $`docker run ${[
    ...Object.entries({ ...env, HOME: "/app", PORT: "5000" })
      .map(([key, value]) => `--env=${key}=${value}`)
      .sort(),
    "--rm",
    `--volume=${dir}:/app`,
    "--workdir=/app",
  ]} ${stack} bash -c ${`for f in .profile.d/*.sh; do . "$f"; done\n${script}`}`;

const serve = async (dir: string): Promise<unknown> => {
  const release = Bun.YAML.parse(
    await $`${buildpack}/bin/release ${dir}`.text(),
  ) as {
    default_process_types: { web: string };
  };
  return run({
    dir,
    script: `(${release.default_process_types.web}) &
for _ in $(seq 100); do curl -fsS "localhost:$PORT" && exit 0; sleep 0.1; done
exit 1`,
  }).json();
};

test("an app with a bun.lock is detected as Bun", async () => {
  const dir = await app({});
  const detect = await $`${buildpack}/bin/detect ${dir}`.nothrow().quiet();
  expect({ exit_code: detect.exitCode, stdout: detect.text() }).toEqual({
    exit_code: 0,
    stdout: "Bun\n",
  });
});

test("an app without a bun lockfile is not detected", async () => {
  const dir = await mkdtemp(join(tmpdir(), "app-"));
  await writeFile(join(dir, "package.json"), "{}");
  const detect = await $`${buildpack}/bin/detect ${dir}`.nothrow().quiet();
  expect({ exit_code: detect.exitCode, stdout: detect.text() }).toEqual({
    exit_code: 1,
    stdout: "",
  });
});

test(
  "an app pinning bun@1.4.4 in packageManager answers on $PORT from its build output with bun 1.4.4",
  async () => {
    const dir = await app({
      packageManager: "bun@1.4.4",
      scripts: {
        build: "bun build server.ts --outdir dist --target bun",
        start: "bun dist/server.js",
      },
    });
    await build(dir);
    expect(await serve(dir)).toEqual({ bun: "1.4.4" });
  },
  deploy_timeout,
);

test(
  "an app without a build script deploys",
  async () => {
    const dir = await app({
      packageManager: "bun@1.4.4",
      scripts: { start: "bun server.ts" },
    });
    await build(dir);
    expect(await serve(dir)).toEqual({ bun: "1.4.4" });
  },
  deploy_timeout,
);

test(
  "an app pinning bun with a range in engines.bun gets the newest matching release",
  async () => {
    const dir = await app({
      engines: { bun: "1.4.0 - 1.4.4" },
      scripts: { start: "bun server.ts" },
    });
    await build(dir);
    expect(await serve(dir)).toEqual({ bun: "1.4.4" });
  },
  deploy_timeout,
);

test(
  "an app requiring node 20.x in engines.node runs node 20",
  async () => {
    const dir = await app({
      engines: { node: "20.x" },
      packageManager: "bun@1.4.4",
    });
    await build(dir);
    expect(await run({ dir, script: "node --version" }).text()).toStartWith(
      "v20.",
    );
  },
  deploy_timeout,
);

test(
  "an app keeps the NODE_ENV set in its environment",
  async () => {
    const dir = await app({ packageManager: "bun@1.4.4" });
    await build(dir);
    expect(
      await run({
        dir,
        env: { NODE_ENV: "staging" },
        script: 'echo "$NODE_ENV"',
      }).text(),
    ).toBe("staging\n");
  },
  deploy_timeout,
);
