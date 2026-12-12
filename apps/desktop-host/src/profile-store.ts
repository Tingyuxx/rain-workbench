import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteFile } from '@workbench/storage';
import {
  applyBundleMigration,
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

// 读改写串行队列：快速连点开关时避免后写覆盖先写
let profileWriteChain: Promise<void> = Promise.resolve();

function enqueueProfileWrite<T>(task: () => Promise<T>): Promise<T> {
  const run = profileWriteChain.catch(() => {}).then(task);
  profileWriteChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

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

      let patch: PatchEntry[] = [];
      try {
        patch = parsePatch(fs.readFileSync(patchPath, 'utf8'));
      } catch (error) {
        console.error(
          `[bundle] ${entry.name} workbench.patch.yml 解析失败:`,
          error,
        );
      }
      return [{ id: entry.name, name, patch }];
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
  const migrate = (value: Profile): Profile =>
    applyBundleMigration(value, bundleIds);

  if (!fs.existsSync(profile)) {
    return migrate(createDefaultProfile(bundleIds));
  }

  try {
    return migrate(
      parseProfileJson(
        fs.readFileSync(profile, 'utf8'),
        bundleIds,
        BUNDLE_ID_ALIASES,
      ),
    );
  } catch {
    return migrate(createDefaultProfile(bundleIds));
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

export interface UserPatchResult {
  entries: PatchEntry[];
  corrupted: boolean;
}

export function readUserPatchResult(profileDir: string): UserPatchResult {
  const { userPatch } = profilePaths(profileDir);
  if (!fs.existsSync(userPatch)) {
    return { entries: [], corrupted: false };
  }

  try {
    return {
      entries: parsePatch(fs.readFileSync(userPatch, 'utf8')),
      corrupted: false,
    };
  } catch (error) {
    console.error('[profile] 用户 patch 解析失败:', error);
    return { entries: [], corrupted: true };
  }
}

export function readUserPatch(profileDir: string): PatchEntry[] {
  return readUserPatchResult(profileDir).entries;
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

export function toggleBundle(
  profileDir: string,
  bundles: BundleDescriptor[],
  bundleId: string,
  enabled: boolean,
): Promise<Profile> {
  return enqueueProfileWrite(async () => {
    const profile = readProfile(
      profileDir,
      bundles.map((bundle) => bundle.id),
    );
    const next = setBundleEnabled(profile, bundleId, enabled);
    await writeProfile(profileDir, next);
    return next;
  });
}

export function togglePlugin(
  profileDir: string,
  pluginId: string,
  enabled: boolean,
): Promise<void> {
  return enqueueProfileWrite(async () => {
    const current = readUserPatchResult(profileDir);
    if (current.corrupted) {
      throw new Error('用户 patch 文件损坏，已拒绝写入以免覆盖');
    }
    await writeUserPatch(
      profileDir,
      upsertOverride(current.entries, pluginId, { disabled: !enabled }),
    );
  });
}
