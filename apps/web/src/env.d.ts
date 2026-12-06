import type { UpdateState } from '@workbench/shared/update/update';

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
    };
  }
}
