import React, { useState, useRef, useEffect, useCallback } from 'react';
import { optimizeCloudinaryImageUrl } from '../utils/mediaUrl';
import { markImageUrlLoaded, unmarkImageUrlLoaded } from '../utils/loadedImageCache';

interface BannerDimensions {
  naturalWidth: number;
  naturalHeight: number;
  renderedWidth: number;
  renderedHeight: number;
  aspectRatio: number;
}

interface RoomBannerCardProps {
  bannerUrl: string;
  roomName: string;
  maxHeight?: number;
  onClick?: () => void;
  className?: string;
  children: React.ReactNode;
}

/**
 * RoomBannerCard
 * يكتشف أبعاد بنر الغرفة الخلفي (العرض والارتفاع الفعلي والطبيعي) تلقائياً عبر onLoad و ResizeObserver،
 * ويعرض بنر الغرفة فوراً دون تأخير أو إخفاء على أي شبكة.
 */
export const RoomBannerCard: React.FC<RoomBannerCardProps> = ({
  bannerUrl,
  roomName,
  maxHeight = 240,
  onClick,
  className = '',
  children
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const infoRef = useRef<HTMLDivElement | null>(null);

  const [dims, setDims] = useState<BannerDimensions | null>(null);
  const safePaddingTop = 6;
  const [failedBannerUrl, setFailedBannerUrl] = useState<string | null>(null);
  const bannerLoadError = Boolean(bannerUrl) && failedBannerUrl === bannerUrl;

  const recalculateBannerMetrics = useCallback(() => {
    const imgEl = imgRef.current;
    const containerEl = containerRef.current;
    if (!imgEl || !containerEl) return;

    const naturalWidth = imgEl.naturalWidth || 0;
    const naturalHeight = imgEl.naturalHeight || 0;
    const renderedWidth = containerEl.clientWidth || imgEl.clientWidth || 0;

    let renderedHeight = imgEl.clientHeight || 0;
    if (naturalWidth > 0 && naturalHeight > 0 && renderedWidth > 0) {
      const proportionalHeight = Math.round((renderedWidth * naturalHeight) / naturalWidth);
      renderedHeight = Math.min(maxHeight, Math.max(renderedHeight, proportionalHeight));
    }

    const aspectRatio = naturalHeight > 0 ? naturalWidth / naturalHeight : 3;
    setDims({
      naturalWidth,
      naturalHeight,
      renderedWidth,
      renderedHeight,
      aspectRatio
    });
  }, [maxHeight]);

  useEffect(() => {
    recalculateBannerMetrics();
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => recalculateBannerMetrics())
        : null;

    if (observer) {
      if (containerRef.current) observer.observe(containerRef.current);
      if (imgRef.current) observer.observe(imgRef.current);
      if (infoRef.current) observer.observe(infoRef.current);
    }

    return () => {
      observer?.disconnect();
    };
  }, [bannerUrl, recalculateBannerMetrics]);

  const trimmedBannerUrl = typeof bannerUrl === 'string' ? bannerUrl.trim() : '';
  const resolvedBannerSrc = trimmedBannerUrl
    ? optimizeCloudinaryImageUrl(trimmedBannerUrl, { maxWidth: 640, quality: 'eco' }) || trimmedBannerUrl
    : '';

  return (
    <div
      ref={containerRef}
      onClick={onClick}
      data-banner-natural={dims ? `${dims.naturalWidth}x${dims.naturalHeight}` : undefined}
      data-banner-rendered-height={dims ? Math.round(dims.renderedHeight) : undefined}
      data-safe-padding-top={safePaddingTop}
      className={`grid grid-cols-1 overflow-hidden relative bg-gradient-to-b from-slate-900 via-slate-900/95 to-slate-800 ${className}`}
    >
      {resolvedBannerSrc && !bannerLoadError && (
        <img
          ref={imgRef}
          src={resolvedBannerSrc}
          alt={roomName}
          referrerPolicy="no-referrer"
          decoding="sync"
          onLoad={() => {
            markImageUrlLoaded(resolvedBannerSrc);
            recalculateBannerMetrics();
          }}
          onError={() => {
            unmarkImageUrlLoaded(resolvedBannerSrc);
            setFailedBannerUrl(bannerUrl);
            setDims(null);
          }}
          style={{ maxHeight: `${maxHeight}px` }}
          className="col-start-1 row-start-1 w-full h-auto min-h-full object-cover select-none pointer-events-none"
          loading="eager"
        />
      )}
      <div
        aria-hidden="true"
        className="col-start-1 row-start-1 bg-gradient-to-b from-black/90 via-black/45 to-transparent pointer-events-none"
      />
      <div
        ref={infoRef}
        className="col-start-1 row-start-1 relative z-10 self-start w-full px-3 pt-1.5 pb-2.5 flex items-start justify-between gap-2 min-w-0"
      >
        {children}
      </div>
    </div>
  );
};
