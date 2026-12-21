const MAX_LOADED_IMAGE_URLS = 600;
const loadedImageUrls = new Set<string>();

/**
 * Tracks image URLs that have finished loading during the current session so
 * remounted drawer cards, virtualized rows, and banners paint immediately at
 * full opacity instead of flashing blank/white on navigation.
 */
export function isImageUrlLoaded(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return loadedImageUrls.has(trimmed);
}

export function markImageUrlLoaded(url?: string | null): void {
  if (!url || typeof url !== 'string') return;
  const trimmed = url.trim();
  if (!trimmed) return;
  if (loadedImageUrls.has(trimmed)) return;
  if (loadedImageUrls.size >= MAX_LOADED_IMAGE_URLS) {
    const oldest = loadedImageUrls.values().next().value;
    if (oldest !== undefined) {
      loadedImageUrls.delete(oldest);
    }
  }
  loadedImageUrls.add(trimmed);
}

export function unmarkImageUrlLoaded(url?: string | null): void {
  if (!url || typeof url !== 'string') return;
  const trimmed = url.trim();
  if (!trimmed) return;
  loadedImageUrls.delete(trimmed);
}

export function clearLoadedImageCache(): void {
  loadedImageUrls.clear();
}
