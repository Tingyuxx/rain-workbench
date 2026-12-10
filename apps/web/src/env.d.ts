import type { UpdateState } from '@workbench/shared/update/update';
import type { AiStreamEvent } from '@workbench/shared/ai/chat';

export {};

declare global {
  interface Window {
    workbench?: {
      invoke: (method: string, params?: unknown) => Promise<unknown>;
      update?: {
        getState: () => Promise<UpdateState>;
        check: () => Promise<UpdateState>;
        download: () => Promise<UpdateState>;
        install: () => Promise<UpdateState>;
        onState: (listener: (state: UpdateState) => void) => () => void;
      };
      window?: {
        minimize: () => void;
        toggleMaximize: () => void;
        close: () => void;
        isMaximized: () => Promise<boolean>;
        onMaximizedChange: (
          listener: (maximized: boolean) => void,
        ) => () => void;
      };
      ai?: {
        onEvent: (listener: (event: AiStreamEvent) => void) => () => void;
      };
    };
  }
}
