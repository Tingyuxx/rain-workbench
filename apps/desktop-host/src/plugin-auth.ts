/**
 * 插件 UI 的调用白名单不信任自声明的 ui.methods：
 * 只保留「由同一 bundle 的宿主插件真实注册」的方法，以及少量明确的跨 bundle 只读能力。
 */

/** 由主进程直接处理、不在 kernel 注册的方法 → 归属 bundle */
const LOCAL_METHOD_BUNDLES: Record<string, string> = {
  'nav.open': 'navigation',
  'nav.openPath': 'navigation',
  'nav.pickPath': 'navigation',
  'media.reveal': 'media',
  'media.copyPath': 'media',
  'media.open': 'media',
};

/** 明确允许的跨 bundle 调用：bundle → 方法 */
const CROSS_BUNDLE_METHODS: Record<string, ReadonlySet<string>> = {
  notes: new Set(['media.list', 'media.search', 'media.import']),
};

export interface UiMethodFilterInput {
  uiId: string;
  methods: readonly string[];
  /** plugin id → 来源 bundle id 列表 */
  references: Record<string, string[]>;
  methodOwner: (method: string) => string | undefined;
}

export function filterUiMethods(input: UiMethodFilterInput): string[] {
  const sources = new Set(input.references[input.uiId] ?? []);

  return input.methods.filter((method) => {
    const localBundle = LOCAL_METHOD_BUNDLES[method];
    if (localBundle) return sources.has(localBundle);

    const owner = input.methodOwner(method);
    if (!owner) return false;
    const ownerSources = input.references[owner] ?? [];
    if (ownerSources.some((source) => sources.has(source))) return true;

    for (const source of sources) {
      if (CROSS_BUNDLE_METHODS[source]?.has(method)) return true;
    }
    return false;
  });
}
