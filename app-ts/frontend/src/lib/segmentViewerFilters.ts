/** Filter saved segments for the list and crop previews (trial scope + DA1/DA2 / pair). */

export const TRIAL_ID_REGEX = /PaPi\d+_\d+/;

export function trialIdFromSourcePath(sourcePath: string): string | null {
  const m = sourcePath.replace(/\\/g, "/").match(TRIAL_ID_REGEX);
  return m ? m[0] : null;
}

export type LiveDemoEmgEntry = { relPath: string; isDA2: boolean };

export type GalleryTrialCatalog = {
  trialId: string;
  emgFiles: LiveDemoEmgEntry[];
  canPairDA: boolean;
};

export type GalleryFilterParams = {
  /** `"all"` or a `PaPi…` trial id */
  trialScope: "all" | string;
  liveEmgPath: string;
  selectedLiveTrial: GalleryTrialCatalog | null;
};

export function filterSegmentsForGallery<T extends { sourcePath: string }>(
  segments: T[],
  params: GalleryFilterParams
): T[] {
  const { trialScope, liveEmgPath, selectedLiveTrial } = params;

  let list =
    trialScope === "all"
      ? segments
      : segments.filter((s) => trialIdFromSourcePath(s.sourcePath) === trialScope);

  if (trialScope === "all") {
    return list;
  }

  if (!selectedLiveTrial || selectedLiveTrial.trialId !== trialScope) {
    return list;
  }

  const da1 = selectedLiveTrial.emgFiles.find((f) => f.relPath.includes("M02DA1"))?.relPath;
  const da2 = selectedLiveTrial.emgFiles.find((f) => f.isDA2 || f.relPath.includes("M02DA2"))
    ?.relPath;

  /** Trial has two DA files: show segments for both (not gated on chart “Pair DA1+DA2”). */
  if (selectedLiveTrial.canPairDA && da1 && da2) {
    const allowed = new Set([da1, da2]);
    return list.filter((s) => allowed.has(s.sourcePath));
  }

  if (liveEmgPath) {
    return list.filter((s) => s.sourcePath === liveEmgPath);
  }

  return list;
}
