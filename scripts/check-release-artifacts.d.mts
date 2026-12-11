export function tagToPackageVersion(tag: string): string | null;

export function checkReleaseArtifacts(
  releaseDir: string,
  rootDir?: string,
): {
  ok: boolean;
  errors: string[];
  packageVersion: string | null;
};
