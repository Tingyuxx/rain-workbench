import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolvePluginAsset } from '../../apps/desktop/src/main/protocol/plugin-assets';

describe('plugin asset resolution', () => {
  const root = path.resolve('C:/workbench/plugins/demo');

  it('resolves a valid plugin asset inside the plugin root', () => {
    expect(
      resolvePluginAsset(root, 'demo', 'workbench-plugin://demo/index.html'),
    ).toBe(path.join(root, 'index.html'));
  });

  it('rejects a different plugin host', () => {
    expect(
      resolvePluginAsset(root, 'demo', 'workbench-plugin://other/index.html'),
    ).toBeNull();
  });

  it('rejects encoded path traversal', () => {
    expect(
      resolvePluginAsset(
        root,
        'demo',
        'workbench-plugin://demo/..%2fsecret.txt',
      ),
    ).toBeNull();
  });

  it('rejects the plugin root itself', () => {
    expect(resolvePluginAsset(root, 'demo', 'workbench-plugin://demo/')).toBeNull();
  });

  it('rejects a dot-dot hostname', () => {
    expect(
      resolvePluginAsset(root, 'demo', 'workbench-plugin://../host/index.js'),
    ).toBeNull();
  });

  it('rejects an empty hostname', () => {
    expect(
      resolvePluginAsset(root, 'demo', 'workbench-plugin:///etc/passwd'),
    ).toBeNull();
  });

  it('rejects encoded backslash traversal', () => {
    expect(
      resolvePluginAsset(root, 'demo', 'workbench-plugin://demo/..%5csecret.txt'),
    ).toBeNull();
  });
});
