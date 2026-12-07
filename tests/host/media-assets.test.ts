import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  mediaContentType,
  parseRange,
  resolveMediaFile,
} from '../../apps/desktop/src/main/media-assets';

const root = path.resolve('C:/workbench/profile/data/media');

describe('media range parsing', () => {
  it('parses closed, open and suffix ranges', () => {
    expect(parseRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 });
    expect(parseRange('bytes=90-', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=0-999', 100)).toEqual({ start: 0, end: 99 });
  });

  it('returns null without a range and invalid for bad ranges', () => {
    expect(parseRange(undefined, 100)).toBeNull();
    expect(parseRange('bytes=100-', 100)).toBe('invalid');
    expect(parseRange('bytes=9-3', 100)).toBe('invalid');
    expect(parseRange('bytes=0-1,3-4', 100)).toBe('invalid');
    expect(parseRange('items=0-1', 100)).toBe('invalid');
    expect(parseRange('bytes=-0', 100)).toBe('invalid');
  });
});

describe('media asset resolution', () => {
  it('resolves media files under the media root', () => {
    const url = 'workbench-media://asset/videos/2026/12/a.mp4';
    expect(resolveMediaFile(root, url)).toBe(
      path.join(root, 'videos/2026/12/a.mp4'),
    );
  });

  it('resolves thumbnail files under the media root', () => {
    const url = 'workbench-media://asset/thumbs/videos/abc.jpg';
    expect(resolveMediaFile(root, url)).toBe(
      path.join(root, 'thumbs/videos/abc.jpg'),
    );
  });

  it('rejects traversal, wrong host and non-media files', () => {
    expect(
      resolveMediaFile(root, 'workbench-media://asset/%2e%2e%2fsecret.mp4'),
    ).toBeNull();
    expect(
      resolveMediaFile(root, 'workbench-media://other/videos/a.mp4'),
    ).toBeNull();
    expect(
      resolveMediaFile(root, 'workbench-media://asset/videos/a.exe'),
    ).toBeNull();
    expect(resolveMediaFile(root, 'https://asset/videos/a.mp4')).toBeNull();
  });

  it('returns null for malformed percent encoding instead of throwing', () => {
    expect(
      resolveMediaFile(root, 'workbench-media://asset/videos/%E0%A4%A.mp4'),
    ).toBeNull();
  });

  it('maps image and video content types', () => {
    expect(mediaContentType('a.PNG')).toBe('image/png');
    expect(mediaContentType('a.mp4')).toBe('video/mp4');
    expect(mediaContentType('a.webm')).toBe('video/webm');
    expect(mediaContentType('a.txt')).toBeNull();
  });
});
