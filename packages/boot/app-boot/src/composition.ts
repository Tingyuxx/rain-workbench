import {
  resolveCompositionLayers,
  type PatchDiagnostic,
  type PatchEntry,
  type PatchLayer,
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
  references: Record<string, string[]>;
}

export async function loadComposition(
  layers: PatchEntry[][],
  loader: CompositionLoader,
): Promise<CompositionResult> {
  return loadCompositionLayers(
    layers.map((entries, index) => ({
      source: `layer-${index}`,
      entries,
    })),
    loader,
  );
}

export async function loadCompositionLayers(
  layers: PatchLayer[],
  loader: CompositionLoader,
): Promise<CompositionResult> {
  const { rows, diagnostics, references } =
    resolveCompositionLayers(layers);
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

    try {
      await loader.load(row);
      loaded.push(row);
    } catch (error) {
      diagnostics.push({
        level: 'error',
        message: `plugin ${row.id} failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      });
    }
  }

  return { loaded, skipped, diagnostics, references };
}
