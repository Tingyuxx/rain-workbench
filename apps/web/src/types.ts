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

export interface AiConfig {
  baseUrl: string;
  model: string;
  timeoutMs: number;
  hasKey: boolean;
}

export interface AiConfigPatch {
  baseUrl: string;
  model: string;
  timeoutMs: number;
  apiKey?: string;
}

export type Tab = 'workbench' | 'ai' | 'plugins' | 'backup' | 'settings';

export type {
  AiChatMessage,
  AiSessionSummary,
  AiStreamEvent,
} from '@workbench/shared/ai/chat';
