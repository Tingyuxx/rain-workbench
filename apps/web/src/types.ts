export interface UiContribution {
  entry: string;
  title?: string;
  slot?: string;
  methods?: string[];
}

export interface BundleInfo {
  id: string;
  name: string;
  enabled: boolean;
  pluginCount: number;
}

export interface PluginInfo {
  id: string;
  name: string;
  enabled: boolean;
  ui?: UiContribution;
}

export interface RpcResult<T> {
  result?: T;
  error?: { message?: string };
}

export type Tab = 'workbench' | 'plugins' | 'settings';

export type DebugAction = 'ping' | 'greet' | 'echo' | 'crash';
