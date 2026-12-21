import React, { useSyncExternalStore } from 'react';
import { Sparkles, X } from 'lucide-react';
import {
  getLiveMicNetQualitySnapshot,
  subscribeLiveMicNetQuality
} from '../utils/micStateStore';
import {
  getMainUploadProgressSnapshot,
  getStoryUploadProgressSnapshot,
  setMainUploadProgressState,
  setStoryUploadProgressState,
  subscribeMainUploadProgress,
  subscribeStoryUploadProgress
} from '../utils/transientUiStore';
import { setUserLocalWeakNetOverride } from '../utils/networkQualityEngine';

export interface LiveMicNetQualityPillProps {
  localWeakNetMode: boolean;
  onEnableWeakNetMode: () => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const LiveMicNetQualityPill = React.memo<LiveMicNetQualityPillProps>(
  ({ localWeakNetMode, onEnableWeakNetMode, showToast }) => {
    const liveMicNetQuality = useSyncExternalStore(
      subscribeLiveMicNetQuality,
      getLiveMicNetQualitySnapshot,
      () => null
    );
    if (!liveMicNetQuality) return null;

    return (
      <>
        <span
          title={`الجودة: ${liveMicNetQuality.label}${liveMicNetQuality.jitterMs !== null ? ` • تذبذب ${Math.round(liveMicNetQuality.jitterMs)}ms` : ''}${liveMicNetQuality.lossPct !== null ? ` • فقدان ${liveMicNetQuality.lossPct.toFixed(1)}%` : ''}`}
          className={`px-1.5 py-0.2 rounded-full text-[9.5px] font-black border shrink-0 ${
            liveMicNetQuality.tone === 'poor'
              ? 'bg-rose-600 text-white border-rose-300'
              : liveMicNetQuality.tone === 'fair'
              ? 'bg-amber-400 text-slate-950 border-amber-200'
              : 'bg-emerald-950/70 text-emerald-200 border-emerald-400/50'
          }`}
        >
          📶 {liveMicNetQuality.label}
          {liveMicNetQuality.jitterMs !== null ? ` (${Math.round(liveMicNetQuality.jitterMs)}ms)` : ''}
        </span>
        {liveMicNetQuality.tone === 'poor' && !localWeakNetMode && (
          <button
            type="button"
            onClick={() => {
              onEnableWeakNetMode();
              setUserLocalWeakNetOverride('weak');
              showToast('تم تفعيل وضع الإنترنت الضعيف لتحسين ثبات المايك 📶', 'info');
            }}
            className="px-1.5 py-0.2 rounded bg-amber-300 hover:bg-amber-200 text-slate-950 text-[9.5px] font-black cursor-pointer shrink-0"
          >
            تخفيف الشبكة
          </button>
        )}
      </>
    );
  }
);
LiveMicNetQualityPill.displayName = 'LiveMicNetQualityPill';

export interface StoryUploadProgressOverlayProps {
  onCancel: () => void;
}

export const StoryUploadProgressOverlay = React.memo<StoryUploadProgressOverlayProps>(({ onCancel }) => {
  const storyUploadProgress = useSyncExternalStore(
    subscribeStoryUploadProgress,
    getStoryUploadProgressSnapshot,
    () => 0
  );

  return (
    <div
      className="fixed inset-0 z-[9995] bg-black/80 flex items-center justify-center p-4 text-white"
      dir="rtl"
    >
      <div className="relative bg-slate-900 border border-amber-500/60 p-5 rounded-2xl max-w-xs w-full text-center space-y-3 shadow-2xl">
        <button
          type="button"
          onClick={() => {
            onCancel();
            setStoryUploadProgressState(0);
          }}
          aria-label="إلغاء الرفع"
          title="إلغاء الرفع"
          className="absolute top-2.5 left-2.5 w-7 h-7 rounded-lg bg-rose-600/85 hover:bg-rose-500 text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
        <Sparkles className="w-8 h-8 text-amber-400 mx-auto animate-spin" />
        <div className="font-bold text-sm text-amber-300">جاري رفع ونشر الخاطرة / الحالة...</div>
        <div className="w-full bg-slate-800 h-2.5 rounded-full overflow-hidden border border-slate-700">
          <div
            className="bg-gradient-to-r from-amber-500 to-yellow-400 h-full transition-[width] duration-200"
            style={{ width: `${storyUploadProgress}%` }}
          />
        </div>
        <div className="text-xs text-slate-400 font-mono">{storyUploadProgress}%</div>
        <div className="text-[10px] text-amber-200/80">ستبقى معروضة لجميع الأعضاء لمدة 24 ساعة ⏳</div>
      </div>
    </div>
  );
});
StoryUploadProgressOverlay.displayName = 'StoryUploadProgressOverlay';

export interface MainUploadProgressBannerProps {
  statusText: string;
  onCancel: () => void;
}

export const MainUploadProgressBanner = React.memo<MainUploadProgressBannerProps>(({ statusText, onCancel }) => {
  const uploadProgress = useSyncExternalStore(
    subscribeMainUploadProgress,
    getMainUploadProgressSnapshot,
    () => null
  );
  if (uploadProgress === null) return null;

  return (
    <div
      className="fixed top-3 left-1/2 -translate-x-1/2 w-[min(92vw,420px)] rounded-xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white px-3 py-2 border border-indigo-400/60 shadow-lg z-[10055]"
      dir="rtl"
    >
      <div className="flex items-center justify-between gap-2 text-[11px] font-bold mb-1">
        <span className="flex items-center gap-1.5 text-indigo-300 min-w-0 truncate">
          <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 shrink-0" />
          <span className="truncate">{statusText || 'جاري رفع الملف...'}</span>
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono text-amber-300 font-black tabular-nums">{uploadProgress}%</span>
          <button
            type="button"
            onClick={() => {
              onCancel();
              setMainUploadProgressState(null);
            }}
            aria-label="إلغاء الرفع"
            title="إلغاء الرفع"
            className="px-2 py-0.5 rounded-md bg-rose-600/90 hover:bg-rose-500 text-white text-[10px] font-black flex items-center gap-1 transition-colors cursor-pointer"
          >
            <X className="w-3 h-3" />
            <span>إلغاء الرفع</span>
          </button>
        </div>
      </div>
      <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-indigo-500 via-purple-500 to-amber-500 transition-[width] duration-150"
          style={{ width: `${uploadProgress}%` }}
        />
      </div>
    </div>
  );
});
MainUploadProgressBanner.displayName = 'MainUploadProgressBanner';
