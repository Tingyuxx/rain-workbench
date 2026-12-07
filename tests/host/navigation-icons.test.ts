import { describe, expect, it } from 'vitest';
import {
  iconPackUrl,
  parseIconHref,
} from '../../apps/desktop-host/src/navigation-icons';

describe('navigation icon parsing', () => {
  it('prefers apple-touch-icon over plain icon', () => {
    const html = [
      '<link rel="icon" href="/favicon-32.png">',
      '<link rel="apple-touch-icon" href="/touch.png">',
    ].join('');

    expect(parseIconHref(html, 'https://example.com/page')).toBe(
      'https://example.com/touch.png',
    );
  });

  it('resolves relative links and handles attribute order', () => {
    const html = '<link href="assets/icon.svg" rel="shortcut icon">';

    expect(parseIconHref(html, 'https://example.com/sub/page')).toBe(
      'https://example.com/sub/assets/icon.svg',
    );
  });

  it('keeps absolute icon urls', () => {
    const html =
      '<link rel="icon" href="https://cdn.example.com/icon.png">';

    expect(parseIconHref(html, 'https://example.com/')).toBe(
      'https://cdn.example.com/icon.png',
    );
  });
});

describe('navigation icon pack urls', () => {
  it('builds urls for both sources and normalizes case', () => {
    expect(iconPackUrl('GitHub', 'dashboard')).toBe(
      'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/github.svg',
    );
    expect(iconPackUrl('github', 'simple')).toBe(
      'https://cdn.simpleicons.org/github',
    );
  });

  it('rejects unsafe or empty slugs', () => {
    expect(iconPackUrl('../etc/passwd', 'dashboard')).toBeNull();
    expect(iconPackUrl('a b', 'simple')).toBeNull();
    expect(iconPackUrl('', 'dashboard')).toBeNull();
  });
});

describe('navigation icon parsing fallback', () => {
  it('returns null when no icon link exists', () => {
    const html = '<link rel="stylesheet" href="/app.css"><title>x</title>';

    expect(parseIconHref(html, 'https://example.com/')).toBeNull();
  });
});
