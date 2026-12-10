export const PNG_HEADER = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

export const MP4_HEADER = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom')]);

/** 生成带合法 PNG 文件头、内容各异的 base64，用于通过魔数校验又不被 sha256 去重。 */
export function pngData(suffix: string): string {
  return Buffer.concat([PNG_HEADER, Buffer.from(suffix)]).toString('base64');
}

/** 生成带合法 MP4 文件头、内容各异的 base64，用于通过魔数校验又不被 sha256 去重。 */
export function mp4Data(suffix: string): string {
  return Buffer.concat([MP4_HEADER, Buffer.from(suffix)]).toString('base64');
}
