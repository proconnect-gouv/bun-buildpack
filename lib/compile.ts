import { $ } from "bun";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  highest_matching_version,
  node_versions,
  npm_versions,
  requested_versions,
} from "./versions.ts";

const header = (text: string) => console.log(`\n-----> ${text}`);
const info = (text: string) => console.log(`       ${text}`);

const fetch_ok = async (url: string, init?: RequestInit) => {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`GET ${url} answered ${response.status}`);
  return response;
};

const download_verified = async ({
  dir,
  file,
  shasums_url,
  url,
}: {
  dir: string;
  file: string;
  shasums_url: string;
  url: string;
}) => {
  const shasums = await (await fetch_ok(shasums_url)).text();
  const expected = shasums
    .split("\n")
    .find((line) => line.endsWith(`  ${file}`))
    ?.split(" ")[0];
  if (expected === undefined)
    throw new Error(`${file} is missing from ${shasums_url}`);
  const bytes = await (await fetch_ok(url)).bytes();
  if (new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== expected) {
    throw new Error(`${url} does not match its sha256 in ${shasums_url}`);
  }
  const path = join(dir, file);
  await Bun.write(path, bytes);
  return path;
};

const install_bun = async ({
  bin_dir,
  requested,
  tmp,
}: {
  bin_dir: string;
  requested: string | undefined;
  tmp: string;
}) => {
  const packument: unknown = await (
    await fetch_ok("https://registry.npmjs.org/bun", {
      headers: { accept: "application/vnd.npm.install-v1+json" },
    })
  ).json();
  const registry = npm_versions(packument);
  const version =
    requested === undefined
      ? registry.latest
      : highest_matching_version({
          available: registry.versions,
          range: requested,
        });
  if (version === undefined)
    throw new Error(`No bun release matches "${requested ?? "latest"}"`);

  header(`Installing bun ${version}`);
  if (requested === undefined) {
    info("No version pinned — installing latest bun");
    info(
      "Pin a version via package.json packageManager or engines.bun to ensure reproducible builds",
    );
  }
  const cpuinfo = await Bun.file("/proc/cpuinfo").text();
  const file = /\bavx2\b/.test(cpuinfo)
    ? "bun-linux-x64.zip"
    : "bun-linux-x64-baseline.zip";
  const release = `https://github.com/oven-sh/bun/releases/download/bun-v${version}`;
  const zip = await download_verified({
    dir: tmp,
    file,
    shasums_url: `${release}/SHASUMS256.txt`,
    url: `${release}/${file}`,
  });
  await mkdir(bin_dir, { recursive: true });
  await $`unzip -q -o -j ${zip} -d ${bin_dir}`;
  await $`ln -sf bun ${join(bin_dir, "bunx")}`;
};

const install_node = async ({
  node_dir,
  requested,
  tmp,
}: {
  node_dir: string;
  requested: string;
  tmp: string;
}) => {
  const index: unknown = await (
    await fetch_ok("https://nodejs.org/dist/index.json")
  ).json();
  const version = highest_matching_version({
    available: node_versions(index),
    range: requested,
  });
  if (version === undefined)
    throw new Error(`No node release matches "${requested}"`);

  header(`Installing node ${version}`);
  const file = `node-v${version}-linux-x64.tar.gz`;
  const dist = `https://nodejs.org/dist/v${version}`;
  const tarball = await download_verified({
    dir: tmp,
    file,
    shasums_url: `${dist}/SHASUMS256.txt`,
    url: `${dist}/${file}`,
  });
  await mkdir(node_dir, { recursive: true });
  await $`tar -xzf ${tarball} -C ${node_dir} --strip-components=1`;
};

const compile = async ([build_dir, cache_dir]: readonly string[]) => {
  if (build_dir === undefined || cache_dir === undefined) {
    throw new Error("Usage: bin/compile <build-dir> <cache-dir> <env-dir>");
  }
  const package_json: unknown = await Bun.file(
    join(build_dir, "package.json"),
  ).json();
  const requested = requested_versions(package_json);
  const bun_bin = join(build_dir, ".scalingo/bun/bin");
  const node_dir = join(build_dir, ".scalingo/node");
  const tmp = await mkdtemp(join(tmpdir(), "bun-buildpack-"));

  await install_bun({ bin_dir: bun_bin, requested: requested.bun, tmp });
  if (requested.node !== undefined) {
    await install_node({ node_dir, requested: requested.node, tmp });
  }

  header("Creating runtime environment");
  const profile_d = join(build_dir, ".profile.d");
  await cp(join(import.meta.dir, "../profile"), profile_d, { recursive: true });
  await Bun.write(
    join(profile_d, "git.sh"),
    `export GIT_SHA=${$.escape(process.env.SOURCE_VERSION ?? "")}\n`,
  );

  $.cwd(build_dir);
  $.env({
    ...process.env,
    NODE_ENV: process.env.NODE_ENV ?? "production",
    NODE_EXTRA_CA_CERTS:
      process.env.NODE_EXTRA_CA_CERTS ??
      "/usr/share/ca-certificates/Scalingo/scalingo-database.pem",
    PATH: `${join(node_dir, "bin")}:${bun_bin}:${process.env.PATH}`,
  });
  const install_cache = join(cache_dir, "bun-install");

  header("Installing dependencies");
  await $`bun install --cache-dir ${install_cache} --frozen-lockfile`;

  header("Build");
  await $`bun run --if-present build`;

  header("Remove development dependencies");
  await rm(join(build_dir, "node_modules"), { force: true, recursive: true });

  header("Installing production dependencies");
  await $`bun install --cache-dir ${install_cache} --frozen-lockfile --production`;
};

try {
  await compile(Bun.argv.slice(2));
} catch (error) {
  console.error(
    ` !     ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
