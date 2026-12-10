import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { filterUiMethods } from '../../apps/desktop-host/src/plugin-auth';
import { isAllowedLocalPath } from '../../apps/desktop/src/main/protocol/path-guard';
import { isAllowedRequestOrigin } from '../../apps/desktop/src/main/protocol/request-origin';

const references = {
  'nav-store': ['navigation'],
  'navigation-ui': ['navigation'],
  'media-store': ['media'],
  'media-images': ['media'],
  'notes-store': ['notes'],
  'notes-ui': ['notes'],
  'fake-ui': ['user'],
};

const owners: Record<string, string> = {
  'nav.state': 'nav-store',
  'nav.openPath': '', // 主进程方法，不经过 kernel
  'media.list': 'media-store',
  'media.delete': 'media-store',
  'notes.list': 'notes-store',
  'finance.state': 'finance-store',
};

const owner = (method: string): string | undefined => owners[method] || undefined;

describe('plugin ui authorization', () => {
  it('allows methods owned by plugins in the same bundle', () => {
    expect(
      filterUiMethods({
        uiId: 'navigation-ui',
        methods: ['nav.state'],
        references,
        methodOwner: owner,
      }),
    ).toEqual(['nav.state']);
  });

  it('allows main-process nav methods only for the navigation bundle', () => {
    expect(
      filterUiMethods({
        uiId: 'navigation-ui',
        methods: ['nav.openPath'],
        references,
        methodOwner: owner,
      }),
    ).toEqual(['nav.openPath']);
    expect(
      filterUiMethods({
        uiId: 'notes-ui',
        methods: ['nav.openPath'],
        references,
        methodOwner: owner,
      }),
    ).toEqual([]);
  });

  it('allows the explicit notes → media read exceptions', () => {
    expect(
      filterUiMethods({
        uiId: 'notes-ui',
        methods: ['media.list', 'media.delete'],
        references,
        methodOwner: owner,
      }),
    ).toEqual(['media.list']);
  });

  it('strips unregistered, foreign and user-injected methods', () => {
    expect(
      filterUiMethods({
        uiId: 'fake-ui',
        methods: ['nav.state', 'finance.state', 'unknown.method'],
        references,
        methodOwner: owner,
      }),
    ).toEqual([]);
    expect(
      filterUiMethods({
        uiId: 'media-images',
        methods: ['finance.state'],
        references,
        methodOwner: owner,
      }),
    ).toEqual([]);
  });
});

describe('local path guard', () => {
  it('accepts ordinary absolute paths', () => {
    expect(isAllowedLocalPath(path.resolve('readme.txt'))).toBe(true);
  });

  it('accepts null, plugin and local dev origins', () => {
    expect(isAllowedRequestOrigin(null, { isPackaged: true })).toBe(true);
    expect(isAllowedRequestOrigin('null', { isPackaged: true })).toBe(true);
    expect(
      isAllowedRequestOrigin('workbench-plugin://media-images', {
        isPackaged: true,
      }),
    ).toBe(true);
    expect(
      isAllowedRequestOrigin('http://localhost:5173', { isPackaged: false }),
    ).toBe(true);
  });

  it('rejects external origins, and localhost in production', () => {
    expect(
      isAllowedRequestOrigin('https://evil.example', { isPackaged: false }),
    ).toBe(false);
    expect(
      isAllowedRequestOrigin('http://localhost:5173', { isPackaged: true }),
    ).toBe(false);
    expect(isAllowedRequestOrigin('garbage', { isPackaged: false })).toBe(false);
  });

  it('rejects UNC shares, empty input and null bytes', () => {
    expect(isAllowedLocalPath('\\\\server\\share\\file.txt')).toBe(false);
    expect(isAllowedLocalPath('//server/share/file.txt')).toBe(false);
    expect(isAllowedLocalPath('')).toBe(false);
    expect(isAllowedLocalPath(`C:\\a\0b`)).toBe(false);
    expect(isAllowedLocalPath(123)).toBe(false);
  });
});
