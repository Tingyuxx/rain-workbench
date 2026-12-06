const PLUGIN_COLORS = ['#4f6bff', '#2fbf71', '#e0559a', '#d79a15', '#8b5cf6'];

export function pluginColor(id: string): string {
  let hash = 0;
  for (const char of id) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return PLUGIN_COLORS[hash % PLUGIN_COLORS.length];
}
