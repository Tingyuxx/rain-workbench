import { z } from 'zod';
import { extractProperties, reservedMetaKeys } from './notes-format';

const propertyKeyPattern = /^[\p{L}\p{N}_-]{1,40}$/u;

export const propertiesSchema = z
  .record(z.string().min(1).max(40), z.string().max(1000))
  .optional();

export function normalizeProperties(
  input: Record<string, string> | undefined,
): Record<string, string> {
  if (!input) return {};
  const entries = Object.entries(input);
  if (entries.length > 50) {
    throw new Error('自定义属性不能超过 50 个');
  }

  const properties: Record<string, string> = {};
  for (const [rawKey, rawValue] of entries) {
    const key = rawKey.trim();
    if (!propertyKeyPattern.test(key)) {
      throw new Error(`无效的属性名：${rawKey}`);
    }
    if ((reservedMetaKeys as readonly string[]).includes(key)) {
      throw new Error(`属性名 ${key} 为保留字段`);
    }
    properties[key] = String(rawValue).slice(0, 1000);
  }
  return properties;
}

/**
 * 以文件现有 frontmatter 为底合并属性：
 * - baseline 是本次编辑开始时的属性快照；只有快照里存在、输入里被删掉的键才会删除，
 *   这样外部进程在编辑期间新增的属性不会被旧快照覆盖丢弃
 * - 进入 UI 的标量属性由传入值整体替换
 * - 数组/对象等复杂值原样保留
 */
export function mergeMeta(
  existingMeta: Record<string, unknown>,
  properties: Record<string, string> | undefined,
  baseline?: Record<string, string>,
): Record<string, unknown> {
  if (properties === undefined) return existingMeta;

  const merged: Record<string, unknown> = { ...existingMeta };
  const exposed = extractProperties(existingMeta);
  const next = normalizeProperties(properties);
  // 未提供基线时按“当前文件暴露的全部属性”处理，保持旧行为
  const baselineKeys = new Set(Object.keys(baseline ?? exposed));

  for (const key of Object.keys(exposed)) {
    if (!baselineKeys.has(key)) continue;
    if (!Object.prototype.hasOwnProperty.call(next, key)) delete merged[key];
  }

  for (const [key, value] of Object.entries(next)) {
    const old = existingMeta[key];
    // 值未改动时保留原始 YAML 类型（数字/布尔不被悄悄改成字符串）
    merged[key] =
      old !== undefined &&
      typeof old !== 'string' &&
      String(old) === value
        ? old
        : value;
  }
  return merged;
}
