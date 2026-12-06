import { parse, stringify } from 'yaml';
import { z } from 'zod';

const configSchema = z.record(z.string(), z.unknown());

const uiSchema = z.object({
  entry: z.string().min(1),
  title: z.string().min(1).optional(),
  slot: z.string().min(1).optional(),
  methods: z.array(z.string().min(1)).optional(),
});

const kindSchema = z.enum(['host', 'worker', 'ui']);

const insertRowSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().min(1),
  kind: kindSchema.optional(),
  config: configSchema.optional(),
  disabled: z.boolean().optional(),
  ui: uiSchema.optional(),
});

const insertSchema = z.object({
  insert: z.array(insertRowSchema).min(1),
});

const overrideSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).optional(),
  kind: kindSchema.optional(),
  config: configSchema.optional(),
  disabled: z.boolean().optional(),
  ui: uiSchema.optional(),
});

const entrySchema = z.union([insertSchema, overrideSchema]);
const patchSchema = z.array(entrySchema);

export type PluginConfig = Record<string, unknown>;
export type PluginKind = 'host' | 'worker' | 'ui';

export interface UiContribution {
  entry: string;
  title?: string;
  slot?: string;
  methods?: string[];
}

export interface PluginRow {
  id: string;
  name: string;
  kind?: PluginKind;
  config: PluginConfig;
  disabled: boolean;
  ui?: UiContribution;
}

export interface PatchInsertRow {
  id?: string;
  name: string;
  kind?: PluginKind;
  config?: PluginConfig;
  disabled?: boolean;
  ui?: UiContribution;
}

export interface PatchInsert {
  insert: PatchInsertRow[];
}

export interface PatchOverride {
  id: string;
  name?: string;
  kind?: PluginKind;
  config?: PluginConfig;
  disabled?: boolean;
  ui?: UiContribution;
}

export type PatchEntry = PatchInsert | PatchOverride;

export interface PatchLayer {
  source?: string;
  entries: PatchEntry[];
}

export interface PatchDiagnostic {
  level: 'warn' | 'error';
  message: string;
}

export interface PatchResolution {
  rows: PluginRow[];
  diagnostics: PatchDiagnostic[];
  references: Record<string, string[]>;
}

export function parsePatch(input: string): PatchEntry[] {
  const data = parse(input);
  if (data === null || data === undefined) return [];
  return patchSchema.parse(data) as PatchEntry[];
}

export interface OverrideChanges {
  name?: string;
  kind?: PluginKind;
  config?: PluginConfig;
  disabled?: boolean;
  ui?: UiContribution;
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

export function resolveComposition(
  layers: PatchEntry[][],
): PatchResolution {
  return resolveCompositionLayers(
    layers.map((entries, index) => ({
      source: `layer-${index}`,
      entries,
    })),
  );
}

export function resolveCompositionLayers(
  layers: PatchLayer[],
): PatchResolution {
  const rows: PluginRow[] = [];
  const byId = new Map<string, PluginRow>();
  const references: Record<string, string[]> = {};
  const diagnostics: PatchDiagnostic[] = [];

  for (const [index, layer] of layers.entries()) {
    const source = layer.source ?? `layer-${index}`;
    const insertedThisLayer = new Set<string>();

    for (const entry of layer.entries) {
      if ('insert' in entry) {
        for (const item of entry.insert) {
          const id = item.id ?? item.name;

          if (insertedThisLayer.has(id)) {
            diagnostics.push({
              level: 'error',
              message: `duplicate plugin id in insert: ${id}`,
            });
            continue;
          }
          insertedThisLayer.add(id);

          const existing = byId.get(id);
          if (existing) {
            if (existing.name !== item.name) {
              diagnostics.push({
                level: 'error',
                message: `plugin id conflict: ${id} (${existing.name} vs ${item.name})`,
              });
              continue;
            }

            references[id] ??= [];
            if (!references[id].includes(source)) {
              references[id].push(source);
            }
            continue;
          }

          const row: PluginRow = {
            id,
            name: item.name,
            config: item.config ?? {},
            disabled: item.disabled ?? false,
            ...(item.kind ? { kind: item.kind } : {}),
            ...(item.ui ? { ui: item.ui } : {}),
          };
          rows.push(row);
          byId.set(id, row);
          references[id] = [source];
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
      if (entry.kind !== undefined) target.kind = entry.kind;
      if (entry.ui !== undefined) target.ui = entry.ui;
    }
  }

  return { rows, diagnostics, references };
}
