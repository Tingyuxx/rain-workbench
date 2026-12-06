export interface Profile {
  bundles: string[];
}

export function createDefaultProfile(bundleIds: string[]): Profile {
  return { bundles: [...bundleIds] };
}

export function normalizeProfile(
  input: unknown,
  bundleIds: string[],
): Profile {
  const raw =
    typeof input === 'object' && input !== null
      ? (input as { bundles?: unknown }).bundles
      : undefined;

  if (!Array.isArray(raw)) {
    return createDefaultProfile(bundleIds);
  }

  const known = new Set(bundleIds);
  const selected = [
    ...new Set(
      raw.filter(
        (id): id is string => typeof id === 'string' && known.has(id),
      ),
    ),
  ];

  return { bundles: selected };
}

export function parseProfileJson(
  text: string,
  bundleIds: string[],
): Profile {
  let data: unknown;

  try {
    data = JSON.parse(text);
  } catch {
    return createDefaultProfile(bundleIds);
  }

  const bundles =
    typeof data === 'object' && data !== null
      ? (
          data as {
            workbench?: { profile?: { bundles?: unknown } };
          }
        ).workbench?.profile?.bundles
      : undefined;

  return normalizeProfile({ bundles }, bundleIds);
}

export function serializeProfile(profile: Profile): string {
  return `${JSON.stringify(
    { workbench: { profile: { bundles: profile.bundles } } },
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
  return { bundles: [...bundles] };
}
