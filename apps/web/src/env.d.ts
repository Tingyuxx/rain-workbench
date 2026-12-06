export {};

declare global {
  interface Window {
    workbench?: {
      invoke: (method: string, params?: unknown) => Promise<unknown>;
    };
  }
}
