const is_record = (
  value: unknown,
): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const string_at = (value: unknown, key: string) => {
  if (!is_record(value)) return undefined;
  const field = value[key];
  return typeof field === "string" ? field : undefined;
};

export const requested_versions = (package_json: unknown) => {
  const package_manager = string_at(package_json, "packageManager");
  const engines = is_record(package_json) ? package_json.engines : undefined;
  return {
    bun: package_manager?.startsWith("bun@")
      ? package_manager.slice("bun@".length).split("+")[0]
      : string_at(engines, "bun"),
    node: string_at(engines, "node"),
  };
};

export const highest_matching_version = ({
  available,
  range,
}: {
  available: readonly string[];
  range: string;
}) =>
  available
    .filter((version) => Bun.semver.satisfies(version, range))
    .sort(Bun.semver.order)
    .at(-1);

export const npm_versions = (packument: unknown) => ({
  latest: string_at(
    is_record(packument) ? packument["dist-tags"] : undefined,
    "latest",
  ),
  versions:
    is_record(packument) && is_record(packument.versions)
      ? Object.keys(packument.versions)
      : [],
});

export const node_versions = (index: unknown) =>
  Array.isArray(index)
    ? index.flatMap((release: unknown) => {
        const version = string_at(release, "version");
        return version === undefined ? [] : [version.replace(/^v/, "")];
      })
    : [];
