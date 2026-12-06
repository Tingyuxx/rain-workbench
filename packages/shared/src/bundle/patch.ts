import { parse, stringify } from 'yaml';
import { z } from 'zod';

const configSchema = z.record(z.string(), z.unknown());

const insertRowSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().min(1),
  config: configSchema.optional(),
  disabled: z.boolean().optional(),
});

const insertSchema = z.object({
  insert: z.array(insertRowSchema).min(1),
});

const overrideSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).optional(),
  config: configSchema.optional(),
  disabled: z.boolean().optional(),
});

const entrySchema = z.union([insertSchema, overrideSchema]);
const patchSchema = z.array(entrySchema);

export type PluginConfig = Record<string, unknown>;

export interface PluginRow {
  id: string;
  name: string;
  config: PluginConfig;
  disabled: boolean;
}

export interface PatchInsertRow {
  id?: string;
  name: string;
  config?: PluginConfig;
  disabled?: boolean;
}

export interface PatchInsert {
  insert: PatchInsertRow[];
}

export interface PatchOverride {
  id: string;
  name?: string;
  config?: PluginConfig;
  disabled?: boolean;
}

export type PatchEntry = PatchInsert | PatchOverride;

export interface PatchDiagnostic {
  level: 'warn' | 'error';
  message: string;
}

export interface PatchResolution {
  rows: PluginRow[];
  diagnostics: PatchDiagnostic[];
}

export function parsePatch(input: string): PatchEntry[] {
  const data = parse(input);
  if (data === null || data === undefined) return [];
  return patchSchema.parse(data) as PatchEntry[];
}

export interface OverrideChanges {
  name?: string;
  config?: PluginConfig;
  disabled?: boolean;
}

export function upsertOverride(
  entries: PatchEntry[],
  id: string,
  changes: OverrideChanges,
): PatchEntry[] {
  const next = [...entries];

  for (let index = next.length - 1; index >= 0; index -= 1) {
    const entry = next[index];
    if ('insert' in entry || entry.id !== id) continue;
    next[index] = { ...entry, ...changes };
    return next;
  }

  next.push({ id, ...changes });
  return next;
}

export function serializePatch(entries: PatchEntry[]): string {
  return stringify(entries);
}

export function resolveComposition(layers: PatchEntry[][]): PatchResolution {
  const rows: PluginRow[] = [];
  const byId = new Map<string, PluginRow>();
  const insertedIds = new Set<string>();
  const diagnostics: PatchDiagnostic[] = [];

  for (const layer of layers) {
    for (const entry of layer) {
      if ('insert' in entry) {
        for (const item of entry.insert) {
          const id = item.id ?? item.name;
          if (insertedIds.has(id)) {
            diagnostics.push({
              level: 'error',
              message: `duplicate plugin id in insert: ${id}`,
            });
            continue;
          }

          insertedIds.add(id);
          const row: PluginRow = {
            id,
            name: item.name,
            config: item.config ?? {},
            disabled: item.disabled ?? false,
          };
          rows.push(row);
          byId.set(id, row);
        }
        continue;
      }

      const target = byId.get(entry.id);
      if (!target) {
        diagnostics.push({
          level: 'warn',
          message: `patch id not found: ${entry.id}`,
        });
        continue;
      }

      if (entry.config !== undefined) target.config = entry.config;
      if (entry.disabled !== undefined) target.disabled = entry.disabled;
      if (entry.name !== undefined) target.name = entry.name;
    }
  }

  return { rows, diagnostics };
}
