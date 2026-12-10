import { $ } from "bun";
import { beforeAll, expect, test } from "bun:test";
import { cp, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const buildpack = join(import.meta.dir, "..");
const deploy_timeout = 300_000;
const stack =
  "scalingo/scalingo-24:v11@sha256:e776957927bce66f12cf838855fcf8c81042f06597598297429a712df699b898";
const start_web = `
for f in .profile.d/*.sh; do . "$f"; done
(eval "$WEB") &
for _ in $(seq 100); do curl -fsS "localhost:$PORT" && exit 0; sleep 0.1; done
exit 1
`;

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

const serve = async (dir: string): Promise<unknown> => {
  const release = Bun.YAML.parse(
    await $`${buildpack}/bin/release ${dir}`.text(),
  ) as {
    default_process_types: { web: string };
  };
  return $`docker run ${[
    "--env=HOME=/app",
    "--env=PORT=5000",
    `--env=WEB=${release.default_process_types.web}`,
    "--rm",
    `--volume=${dir}:/app`,
    "--workdir=/app",
  ]} ${stack} bash -c ${start_web}`.json();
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

test.failing(
  "an app pinning bun@1.4.4 in packageManager answers on $PORT with bun 1.4.4",
  async () => {
    const dir = await app({
      packageManager: "bun@1.4.4",
      scripts: { build: "true", start: "bun server.ts" },
    });
    await build(dir);
    expect(await serve(dir)).toEqual({ bun: "1.4.4" });
  },
  deploy_timeout,
);

test.failing(
  "an app without a build script deploys",
  async () => {
    const dir = await app({
      packageManager: "bun@1.4.4",
      scripts: { start: "bun server.ts" },
    });
    await build(dir);
  },
  deploy_timeout,
);

test.failing(
  "an app pinning bun with a range in engines.bun deploys",
  async () => {
    const dir = await app({
      engines: { bun: "^1.4.0" },
      scripts: { build: "true", start: "bun server.ts" },
    });
    await build(dir);
  },
  deploy_timeout,
);
