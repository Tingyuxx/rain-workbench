import {
  resolveComposition,
  type PatchDiagnostic,
  type PatchEntry,
  type PluginRow,
} from '@workbench/shared/bundle/patch';

export interface CompositionLoader {
  canLoad(name: string): boolean;
  load(row: PluginRow): Promise<unknown> | unknown;
}

export interface CompositionResult {
  loaded: PluginRow[];
  skipped: PluginRow[];
  diagnostics: PatchDiagnostic[];
}

export async function loadComposition(
  layers: PatchEntry[][],
  loader: CompositionLoader,
): Promise<CompositionResult> {
  const { rows, diagnostics } = resolveComposition(layers);
  const loaded: PluginRow[] = [];
  const skipped: PluginRow[] = [];

  for (const row of rows) {
    if (row.disabled) {
      skipped.push(row);
      continue;
    }

    if (!loader.canLoad(row.name)) {
      diagnostics.push({
        level: 'error',
        message: `plugin module not found: ${row.name}`,
      });
      continue;
    }

    await loader.load(row);
    loaded.push(row);
  }

  return { loaded, skipped, diagnostics };
}
