import { describe, expect, it } from 'vitest';
import { matchesMediaMagic } from '../../apps/desktop-host/src/media-magic';

describe('media magic numbers', () => {
  it('accepts matching image headers', () => {
    expect(
      matchesMediaMagic(
        'image/png',
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]),
      ),
    ).toBe(true);
    expect(
      matchesMediaMagic('image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0])),
    ).toBe(true);
    expect(
      matchesMediaMagic('image/gif', Buffer.from('GIF89a...', 'latin1')),
    ).toBe(true);
    expect(
      matchesMediaMagic(
        'image/webp',
        Buffer.concat([
          Buffer.from('RIFF'),
          Buffer.alloc(4),
          Buffer.from('WEBP'),
        ]),
      ),
    ).toBe(true);
  });

  it('accepts matching video headers', () => {
    expect(
      matchesMediaMagic(
        'video/mp4',
        Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom')]),
      ),
    ).toBe(true);
    expect(
      matchesMediaMagic(
        'video/webm',
        Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0]),
      ),
    ).toBe(true);
    expect(
      matchesMediaMagic('video/ogg', Buffer.from('OggS...', 'latin1')),
    ).toBe(true);
  });

  it('rejects mismatched content and passes unknown types', () => {
    expect(
      matchesMediaMagic('image/png', Buffer.from('not a png')),
    ).toBe(false);
    expect(
      matchesMediaMagic('video/mp4', Buffer.from([0x89, 0x50, 0x4e, 0x47])),
    ).toBe(false);
    expect(matchesMediaMagic('application/octet-stream', Buffer.from('x'))).toBe(
      true,
    );
  });
});
