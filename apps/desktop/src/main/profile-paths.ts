import path from 'node:path';
import { app } from 'electron';

export function profileDirPath(): string {
  return (
    process.env.WORKBENCH_PROFILE_DIR ??
    path.join(app.getPath('userData'), 'profile')
  );
}

export function mediaRootPath(): string {
  return path.join(profileDirPath(), 'data', 'media-store', 'media');
}

export function aiSecretDir(): string {
  return path.join(app.getPath('userData'), 'ai');
}

export function hostEntryPath(isDev: boolean, projectRoot: string): string {
  return isDev
    ? path.resolve(projectRoot, 'apps/desktop-host/dist/index.js')
    : path.join(process.resourcesPath, 'host', 'index.js');
}

export function pluginsRoot(isDev: boolean, projectRoot: string): string {
  return isDev
    ? path.resolve(projectRoot, 'apps/desktop/resources/plugins')
    : path.join(process.resourcesPath, 'plugins');
}
