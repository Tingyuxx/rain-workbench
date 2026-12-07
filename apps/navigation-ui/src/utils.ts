import type { NavLink } from './types';

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function displayHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function displayTarget(link: NavLink): string {
  if (link.kind === 'web') return displayHost(link.url);
  const parts = link.url.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? link.url;
}
