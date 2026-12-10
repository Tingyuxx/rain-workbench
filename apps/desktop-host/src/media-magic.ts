function ascii(bytes: Buffer, offset: number, length: number): string {
  return bytes.subarray(offset, offset + length).toString('latin1');
}

function hasPrefix(bytes: Buffer, prefix: number[]): boolean {
  if (bytes.length < prefix.length) return false;
  return prefix.every((value, index) => bytes[index] === value);
}

/**
 * 用文件头校验声明的 MIME；未收录的类型直接放行，避免误伤。
 */
export function matchesMediaMagic(mime: string, bytes: Buffer): boolean {
  switch (mime) {
    case 'image/png':
      return hasPrefix(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/jpeg':
      return hasPrefix(bytes, [0xff, 0xd8, 0xff]);
    case 'image/gif':
      return ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a';
    case 'image/webp':
      return ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP';
    case 'image/avif':
      return ascii(bytes, 4, 4) === 'ftyp' && /^avi[fs]$/.test(ascii(bytes, 8, 4));
    case 'video/mp4':
    case 'video/quicktime':
    case 'video/x-m4v':
      return ascii(bytes, 4, 4) === 'ftyp';
    case 'video/webm':
      return hasPrefix(bytes, [0x1a, 0x45, 0xdf, 0xa3]);
    case 'video/ogg':
      return ascii(bytes, 0, 4) === 'OggS';
    default:
      return true;
  }
}
