export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function displayHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}
