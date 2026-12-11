import { net } from 'electron';
import type { UpdateState } from '@workbench/shared/update/update';
import {
  normalizeReleaseNotes,
  type ReleaseNotesResult,
  type UpdateServiceOptions,
} from './update-types';

const REPO = 'Tingyuxx/rain-workbench';

export function releaseUrlFor(
  baseUrl: string,
  version: string,
): string | undefined {
  return baseUrl ? `${baseUrl}/${encodeURIComponent(version)}` : undefined;
}

/** 更新元数据没有说明时，从 GitHub Release API 补一次；失败静默。 */
export async function hydrateReleaseNotes(options: {
  version: string;
  fetchNotes: NonNullable<UpdateServiceOptions['fetchReleaseNotes']>;
  getState: () => UpdateState;
  patch: (partial: Partial<UpdateState>) => void;
}): Promise<void> {
  try {
    const result = await options.fetchNotes(options.version);
    if (!result) return;
    const state = options.getState();
    if (state.availableVersion !== options.version) return;
    options.patch({
      releaseNotes: state.releaseNotes ?? result.notes,
      releaseDate: state.releaseDate ?? result.publishedAt,
      updateSize: state.updateSize ?? result.size,
    });
  } catch {
    // 说明只是锦上添花，不影响检查/下载
  }
}

export async function fetchGitHubReleaseNotes(
  displayVersion: string,
): Promise<ReleaseNotesResult | null> {
  const tag = displayVersion.startsWith('v')
    ? displayVersion
    : `v${displayVersion}`;
  const response = await net.fetch(
    `https://api.github.com/repos/${REPO}/releases/tags/${encodeURIComponent(tag)}`,
    {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'tingyu-workbench',
      },
    },
  );
  if (!response.ok) return null;
  const data = (await response.json()) as {
    body?: unknown;
    published_at?: unknown;
    assets?: Array<{ name?: unknown; size?: unknown }>;
  };
  const installer = (data.assets ?? []).find(
    (asset) =>
      typeof asset.name === 'string' && asset.name.endsWith('.exe'),
  );
  return {
    notes: normalizeReleaseNotes(
      typeof data.body === 'string' ? data.body : undefined,
    ),
    publishedAt:
      typeof data.published_at === 'string' ? data.published_at : undefined,
    size: typeof installer?.size === 'number' ? installer.size : undefined,
  };
}
