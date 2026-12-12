export interface Profile {
  bundles: string[];
  /** 用户已见过（包括关闭过）的 bundle id；旧 profile 无此字段。 */
  seen?: string[];
}

/** 旧 bundle id → 新 id 的兼容映射，例如目录改名后的历史 profile。 */
export type BundleIdAliases = Record<string, string>;

function resolveBundleId(
  id: string,
  aliases: BundleIdAliases | undefined,
): string {
  return aliases?.[id] ?? id;
}

function sanitizeIds(
  raw: unknown,
  bundleIds: string[],
  aliases?: BundleIdAliases,
): string[] {
  if (!Array.isArray(raw)) return [];
  const known = new Set(bundleIds);
  return [
    ...new Set(
      raw
        .filter((id): id is string => typeof id === 'string')
        .map((id) => resolveBundleId(id, aliases))
        .filter((id) => known.has(id)),
    ),
  ];
}

export function createDefaultProfile(bundleIds: string[]): Profile {
  return { bundles: [...bundleIds] };
}

export function normalizeProfile(
  input: unknown,
  bundleIds: string[],
  aliases?: BundleIdAliases,
): Profile {
  const raw =
    typeof input === 'object' && input !== null
      ? (input as { bundles?: unknown }).bundles
      : undefined;

  if (!Array.isArray(raw)) {
    return createDefaultProfile(bundleIds);
  }

  return { bundles: sanitizeIds(raw, bundleIds, aliases) };
}

export function parseProfileJson(
  text: string,
  bundleIds: string[],
  aliases?: BundleIdAliases,
): Profile {
  let data: unknown;

  try {
    data = JSON.parse(text);
  } catch {
    return createDefaultProfile(bundleIds);
  }

  const input =
    typeof data === 'object' && data !== null
      ? (data as {
          workbench?: { profile?: { bundles?: unknown; seen?: unknown } };
        }).workbench?.profile
      : undefined;

  const profile = normalizeProfile(
    { bundles: input?.bundles },
    bundleIds,
    aliases,
  );
  if (Array.isArray(input?.seen)) {
    profile.seen = sanitizeIds(input.seen, bundleIds, aliases);
  }
  return profile;
}

export function serializeProfile(profile: Profile): string {
  const out: { bundles: string[]; seen?: string[] } = {
    bundles: profile.bundles,
  };
  if (profile.seen) out.seen = profile.seen;
  return `${JSON.stringify(
    { workbench: { profile: out } },
    null,
    2,
  )}\n`;
}

export function setBundleEnabled(
  profile: Profile,
  bundleId: string,
  enabled: boolean,
): Profile {
  const bundles = new Set(profile.bundles);
  if (enabled) bundles.add(bundleId);
  else bundles.delete(bundleId);

  // 没有 seen 的旧 profile 保持返回形状不变；有 seen 时记录"见过"，
  // 避免用户主动关闭的 bundle 在下次启动被当作新增复活。
  if (profile.seen === undefined) {
    return { bundles: [...bundles] };
  }
  const seen = new Set(profile.seen);
  seen.add(bundleId);
  return { bundles: [...bundles], seen: [...seen] };
}

/**
 * B1 迁移：把从未见过的已知 bundle 自动启用，并把当前已知集合并入 seen。
 * 旧 profile 没有 seen 时，首次会把全部已知 bundle 启用一次；
 * 用户之后关闭的 bundle 已在 seen 中，不会再次被启用。
 */
export function applyBundleMigration(
  profile: Profile,
  bundleIds: string[],
): Profile {
  const known = new Set(bundleIds);
  const seen = new Set((profile.seen ?? []).filter((id) => known.has(id)));
  const bundles = new Set(profile.bundles.filter((id) => known.has(id)));

  for (const id of known) {
    if (!seen.has(id)) {
      bundles.add(id);
      seen.add(id);
    }
  }

  return { bundles: [...bundles], seen: [...seen] };
}
