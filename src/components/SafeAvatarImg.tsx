import React, { useState, useSyncExternalStore } from 'react';
import { getDefaultAppAvatarUrl, subscribeDefaultAppAvatar } from '../utils/appIconSync';
import { optimizeCloudinaryImageUrl } from '../utils/mediaUrl';

export interface SafeAvatarImgProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src?: string | null;
  fallbackLabel?: string;
}

export function getAvatarInitial(label?: string): string {
  const clean = (label || '').trim();
  if (!clean) return '؟';
  return Array.from(clean)[0]?.toUpperCase() || '؟';
}

function getFallbackFontSizeClass(className: string): string {
  if (/\b(?:w-24|w-28|w-32|h-24|h-28|h-32)\b/.test(className)) return 'text-3xl';
  if (/\b(?:w-16|w-20|h-16|h-20)\b/.test(className)) return 'text-2xl';
  if (/\b(?:w-10|w-11|w-12|w-14|h-10|h-11|h-12|h-14)\b/.test(className)) return 'text-sm';
  return 'text-[11px]';
}

/**
 * Renders the member's own avatar URL when loadable; otherwise falls back to
 * the live uploaded `app_icon` default avatar, and finally to a clean CSS initials badge.
 */
export const SafeAvatarImg: React.FC<SafeAvatarImgProps> = ({
  src,
  alt = '',
  className = '',
  fallbackLabel,
  onError,
  onLoad: _onLoad,
  loading: _loading,
  decoding: _decoding,
  fetchPriority: _fetchPriority,
  referrerPolicy: _referrerPolicy,
  crossOrigin: _crossOrigin,
  srcSet: _srcSet,
  sizes: _sizes,
  useMap: _useMap,
  ...rest
}) => {
  const trimmed = typeof src === 'string' ? src.trim() : '';
  const defaultAppAvatar = useSyncExternalStore(
    subscribeDefaultAppAvatar,
    getDefaultAppAvatarUrl,
    () => ''
  );
  const optimizedDefaultAvatar = defaultAppAvatar
    ? optimizeCloudinaryImageUrl(defaultAppAvatar, { isAvatar: true, maxWidth: 128, quality: 'low' }) || defaultAppAvatar
    : '';
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [failedDefaultSrc, setFailedDefaultSrc] = useState<string | null>(null);

  const primaryCandidate = trimmed && failedSrc !== trimmed ? trimmed : '';
  const defaultCandidate =
    optimizedDefaultAvatar && failedDefaultSrc !== optimizedDefaultAvatar ? optimizedDefaultAvatar : '';
  const activeSrc = primaryCandidate || defaultCandidate;

  if (!activeSrc) {
    const initial = getAvatarInitial(fallbackLabel || alt);
    const fontSizeClass = getFallbackFontSizeClass(className);
    return (
      <div
        {...(rest as React.HTMLAttributes<HTMLDivElement>)}
        role="img"
        aria-label={alt || initial}
        className={`${className} flex items-center justify-center bg-gradient-to-br from-slate-700 to-slate-900 text-amber-200 font-black select-none shrink-0 leading-none ${fontSizeClass}`}
      >
        {initial}
      </div>
    );
  }

  return (
    <img
      {...rest}
      src={activeSrc}
      alt={alt}
      className={className}
      loading={_loading}
      decoding={_decoding}
      fetchPriority={_fetchPriority}
      referrerPolicy={_referrerPolicy}
      crossOrigin={_crossOrigin}
      srcSet={_srcSet}
      sizes={_sizes}
      onLoad={_onLoad}
      onError={(e) => {
        if (primaryCandidate) {
          setFailedSrc(trimmed);
          if (!defaultCandidate) onError?.(e);
        } else {
          setFailedDefaultSrc(optimizedDefaultAvatar);
          onError?.(e);
        }
      }}
    />
  );
};
