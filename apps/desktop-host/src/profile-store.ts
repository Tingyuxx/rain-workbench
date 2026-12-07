import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteFile } from '@workbench/storage';
import {
  createDefaultProfile,
  parseProfileJson,
  serializeProfile,
  setBundleEnabled,
  type Profile,
} from '@workbench/shared/profile/profile';
import {
  parsePatch,
  serializePatch,
  upsertOverride,
  type PatchEntry,
} from '@workbench/shared/bundle/patch';

export interface BundleDescriptor {
  id: string;
  name: string;
  patch: PatchEntry[];
}

// 旧 profile 记录的 bundle id 映射到当前目录名（如 media-poc → media）。
const BUNDLE_ID_ALIASES: Record<string, string> = { 'media-poc': 'media' };

export function discoverBundles(
  bundlesDir: string | undefined,
): BundleDescriptor[] {
  if (!bundlesDir || !fs.existsSync(bundlesDir)) return [];

  return fs
    .readdirSync(bundlesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const dir = path.join(bundlesDir, entry.name);
      const patchPath = path.join(dir, 'workbench.patch.yml');
      if (!fs.existsSync(patchPath)) return [];

      let name = entry.name;
      const packagePath = path.join(dir, 'package.json');
      if (fs.existsSync(packagePath)) {
        try {
          const pkg = JSON.parse(
            fs.readFileSync(packagePath, 'utf8'),
          ) as { description?: unknown };
          if (typeof pkg.description === 'string') {
            name = pkg.description;
          }
        } catch {
          // 忽略损坏的 bundle package.json，继续用目录名
        }
      }

      return [
        {
          id: entry.name,
          name,
          patch: parsePatch(fs.readFileSync(patchPath, 'utf8')),
        },
      ];
    });
}

function profilePaths(profileDir: string) {
  return {
    profile: path.join(profileDir, 'package.json'),
    userPatch: path.join(profileDir, 'workbench.patch.yml'),
  };
}

export function readProfile(
  profileDir: string,
  bundleIds: string[],
): Profile {
  const { profile } = profilePaths(profileDir);
  if (!fs.existsSync(profile)) {
    return createDefaultProfile(bundleIds);
  }

  try {
    return parseProfileJson(
      fs.readFileSync(profile, 'utf8'),
      bundleIds,
      BUNDLE_ID_ALIASES,
    );
  } catch {
    return createDefaultProfile(bundleIds);
  }
}

export async function writeProfile(
  profileDir: string,
  profile: Profile,
): Promise<void> {
  await atomicWriteFile(
    profilePaths(profileDir).profile,
    serializeProfile(profile),
  );
}

export function readUserPatch(profileDir: string): PatchEntry[] {
  const { userPatch } = profilePaths(profileDir);
  if (!fs.existsSync(userPatch)) return [];

  try {
    return parsePatch(fs.readFileSync(userPatch, 'utf8'));
  } catch {
    return [];
  }
}

export async function writeUserPatch(
  profileDir: string,
  entries: PatchEntry[],
): Promise<void> {
  await atomicWriteFile(
    profilePaths(profileDir).userPatch,
    serializePatch(entries),
  );
}

export async function toggleBundle(
  profileDir: string,
  bundles: BundleDescriptor[],
  bundleId: string,
  enabled: boolean,
): Promise<Profile> {
  const profile = readProfile(
    profileDir,
    bundles.map((bundle) => bundle.id),
  );
  const next = setBundleEnabled(profile, bundleId, enabled);
  await writeProfile(profileDir, next);
  return next;
}

export async function togglePlugin(
  profileDir: string,
  pluginId: string,
  enabled: boolean,
): Promise<void> {
  const entries = readUserPatch(profileDir);
  await writeUserPatch(
    profileDir,
    upsertOverride(entries, pluginId, { disabled: !enabled }),
  );
}
