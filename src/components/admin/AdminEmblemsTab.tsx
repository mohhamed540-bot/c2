import React, { useState, useEffect, useRef } from 'react';
import {
  Palette,
  Download,
  Check,
  PlusCircle,
  Copy,
  Trash2,
  Award,
  Zap
} from 'lucide-react';
import { optimizeCloudinaryImageUrl } from '../../utils/mediaUrl';
import {
  EmblemType,
  EmblemsConfig,
  EmojiSizeSetting,
  DEFAULT_APP_ICON,
  DEFAULT_FALCON_CHAT_BANNER,
  DEFAULT_FALCON_AVATAR_ICON
} from '../../utils/emblemsSystem';
import { uploadMediaWithProgress, formatUploadDestinationNotice, type UploadMediaResult } from '../../utils/connectionKeepAlive';
import { formatMediaByteSize } from '../../utils/mediaCompressor';
import type { RegisteredMemberItem } from '../../types/chat';
import type { OpenPromptDialogFn } from './adminTypes';
import { MemberChatMediaSizeCard } from './MemberChatMediaSizeCard';

export interface AdminEmblemsTabProps {
  emblemsConfig: EmblemsConfig;
  falconChatBanner?: string;
  falconAvatarIcon?: string;
  appIconUrl?: string;
  allRegisteredMembers: RegisteredMemberItem[];
  onUpdateFalconAssets?: (assets: { falconChatBanner?: string; falconAvatarIcon?: string; appIconUrl?: string }) => void;
  onAddEmblem?: (data: { type: EmblemType; title: string; imageUrl: string; targetMember?: string; requiredRole?: string }) => void;
  onAddEmblemsBatch?: (items: Array<{ type: EmblemType; title: string; imageUrl: string; targetMember?: string; requiredRole?: string }>) => void;
  onDeleteEmblem?: (id: string) => void;
  onUpdateEmojiSize?: (size: EmojiSizeSetting) => void;
  onAssignMemberBanner?: (username: string, bannerUrl?: string) => void;
  onGrantMemberGift?: (username: string, giftUrl: string, giftTitle?: string) => void;
  onRemoveMemberGift?: (username: string, giftUrl: string) => void;
  onAdminAction: (action: string, targetUsername?: string, value?: unknown, reason?: string) => void;
  openPromptDialog: OpenPromptDialogFn;
  memberBannerScale?: number;
  memberAvatarScale?: number;
  onChangeMemberMediaScale?: (next: { memberBannerScale?: number; memberAvatarScale?: number }) => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const AdminEmblemsTab: React.FC<AdminEmblemsTabProps> = ({
  emblemsConfig,
  falconChatBanner,
  falconAvatarIcon,
  appIconUrl,
  allRegisteredMembers,
  onUpdateFalconAssets,
  onAddEmblem,
  onAddEmblemsBatch,
  onDeleteEmblem,
  onUpdateEmojiSize,
  onAssignMemberBanner,
  onGrantMemberGift,
  onRemoveMemberGift,
  onAdminAction,
  openPromptDialog,
  memberBannerScale = 100,
  memberAvatarScale = 100,
  onChangeMemberMediaScale,
  showToast
}) => {
  const [emblemSubTab, setEmblemSubTab] = useState<'branding' | 'banners' | 'gifts' | 'stickers' | 'emojis'>('branding');
  const defaultFalconChatBanner = falconChatBanner || emblemsConfig?.falconChatBanner || DEFAULT_FALCON_CHAT_BANNER;
  const defaultFalconAvatarIcon = falconAvatarIcon || emblemsConfig?.falconAvatarIcon || DEFAULT_FALCON_AVATAR_ICON;
  const defaultAppIconUrl = appIconUrl || emblemsConfig?.appIconUrl || DEFAULT_APP_ICON;
  const [isUploadingBanner, setIsUploadingBanner] = useState<boolean>(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState<boolean>(false);
  const [isUploadingAppIcon, setIsUploadingAppIcon] = useState<boolean>(false);
  const [singleEmblemUploading, setSingleEmblemUploading] = useState<EmblemType | null>(null);
  const falconBannerAbortRef = useRef<AbortController | null>(null);
  const falconAvatarAbortRef = useRef<AbortController | null>(null);
  const appIconAbortRef = useRef<AbortController | null>(null);
  const singleEmblemAbortRef = useRef<AbortController | null>(null);
  const batchEmblemAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      try {
        falconBannerAbortRef.current?.abort();
      } catch {}
      try {
        falconAvatarAbortRef.current?.abort();
      } catch {}
      try {
        appIconAbortRef.current?.abort();
      } catch {}
      try {
        singleEmblemAbortRef.current?.abort();
      } catch {}
      try {
        batchEmblemAbortRef.current?.abort();
      } catch {}
    };
  }, []);

  const handleAbortFalconBanner = () => {
    try {
      falconBannerAbortRef.current?.abort();
    } catch {}
    falconBannerAbortRef.current = null;
    setIsUploadingBanner(false);
    showToast('تم إلغاء رفع بنر الشات', 'info');
  };

  const handleAbortFalconAvatar = () => {
    try {
      falconAvatarAbortRef.current?.abort();
    } catch {}
    falconAvatarAbortRef.current = null;
    setIsUploadingAvatar(false);
    showToast('تم إلغاء رفع أيقونة الصقر', 'info');
  };

  const handleAbortAppIcon = () => {
    try {
      appIconAbortRef.current?.abort();
    } catch {}
    appIconAbortRef.current = null;
    setIsUploadingAppIcon(false);
    showToast('تم إلغاء رفع أيقونة التطبيق', 'info');
  };

  const handleAbortSingleEmblem = () => {
    try {
      singleEmblemAbortRef.current?.abort();
    } catch {}
    singleEmblemAbortRef.current = null;
    setSingleEmblemUploading(null);
    showToast('تم إلغاء الرفع', 'info');
  };

  const handleAbortBatchEmblems = () => {
    try {
      batchEmblemAbortRef.current?.abort();
    } catch {}
    batchEmblemAbortRef.current = null;
    setBatchEmblemUpload(null);
    showToast('تم إلغاء الرفع المتعدد', 'info');
  };

  const [falconBannerOverride, setFalconBannerOverride] = useState<{
    syncProp: string | undefined;
    value: string;
  } | null>(null);
  const falconChatBannerInput =
    falconBannerOverride && falconBannerOverride.syncProp === falconChatBanner
      ? falconBannerOverride.value
      : falconChatBanner !== undefined
      ? falconChatBanner || DEFAULT_FALCON_CHAT_BANNER
      : defaultFalconChatBanner;
  const setFalconChatBannerInput = (val: string) =>
    setFalconBannerOverride({ syncProp: falconChatBanner, value: val });

  const [falconAvatarOverride, setFalconAvatarOverride] = useState<{
    syncProp: string | undefined;
    value: string;
  } | null>(null);
  const falconAvatarIconInput =
    falconAvatarOverride && falconAvatarOverride.syncProp === falconAvatarIcon
      ? falconAvatarOverride.value
      : falconAvatarIcon !== undefined
      ? falconAvatarIcon || DEFAULT_FALCON_AVATAR_ICON
      : defaultFalconAvatarIcon;
  const setFalconAvatarIconInput = (val: string) =>
    setFalconAvatarOverride({ syncProp: falconAvatarIcon, value: val });

  const [appIconOverride, setAppIconOverride] = useState<{
    syncProp: string | undefined;
    value: string;
  } | null>(null);
  const appIconUrlInput =
    appIconOverride && appIconOverride.syncProp === appIconUrl
      ? appIconOverride.value
      : appIconUrl !== undefined
      ? appIconUrl || DEFAULT_APP_ICON
      : defaultAppIconUrl;
  const setAppIconUrlInput = (val: string) =>
    setAppIconOverride({ syncProp: appIconUrl, value: val });

  const [bannerTitleInput, setBannerTitleInput] = useState('');
  const [bannerUrlInput, setBannerUrlInput] = useState('');
  const [bannerRoleInput, setBannerRoleInput] = useState('all');
  const [bannerSearchQuery, setBannerSearchQuery] = useState('');

  const [giftTitleInput, setGiftTitleInput] = useState('');
  const [giftUrlInput, setGiftUrlInput] = useState('');
  const [grantSelectedGiftUrl, setGrantSelectedGiftUrl] = useState('');
  const [grantTargetMember, setGrantTargetMember] = useState('');

  const [stickerTitleInput, setStickerTitleInput] = useState('');
  const [stickerUrlInput, setStickerUrlInput] = useState('');

  const [emojiTitleInput, setEmojiTitleInput] = useState('');
  const [emojiUrlInput, setEmojiUrlInput] = useState('');
  const [emojiSearchQuery, setEmojiSearchQuery] = useState('');

  const [batchEmblemUpload, setBatchEmblemUpload] = useState<{
    type: EmblemType;
    current: number;
    total: number;
  } | null>(null);

  const handleSingleEmblemUpload = async (
    type: EmblemType,
    file: File,
    label: string,
    onUrlReady: (url: string, res: UploadMediaResult) => void
  ) => {
    try {
      singleEmblemAbortRef.current?.abort();
    } catch {}
    const controller = new AbortController();
    singleEmblemAbortRef.current = controller;
    setSingleEmblemUploading(type);
    showToast(`جاري رفع ${label}... ⏳`, 'info');
    try {
      const res = await uploadMediaWithProgress(file, undefined, { purpose: type }, controller.signal);
      if (!controller.signal.aborted && res?.url) {
        onUrlReady(res.url, res);
      }
    } catch (err: unknown) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        showToast(`فشل رفع ${label}: ` + (err instanceof Error ? err.message : 'خطأ'), 'error');
      }
    } finally {
      if (singleEmblemAbortRef.current === controller) {
        singleEmblemAbortRef.current = null;
        setSingleEmblemUploading(null);
      }
    }
  };

  const handleBatchEmblemFiles = async (
    type: EmblemType,
    files: File[],
    options?: { titlePrefix?: string; requiredRole?: string }
  ) => {
    if (!files || files.length === 0) return;
    if (batchEmblemUpload) {
      showToast('يوجد رفع متعدد قيد التنفيذ حالياً، يرجى الانتظار...', 'info');
      return;
    }

    const purpose: 'banner' | 'gift' | 'sticker' | 'emoji' = type;
    const prefix = (options?.titlePrefix || '').trim();
    const requiredRole = options?.requiredRole;

    try {
      batchEmblemAbortRef.current?.abort();
    } catch {}
    const controller = new AbortController();
    batchEmblemAbortRef.current = controller;

    setBatchEmblemUpload({ type, current: 0, total: files.length });
    const uploadedResults: Array<{
      index: number;
      type: EmblemType;
      title: string;
      imageUrl: string;
      requiredRole?: string;
    }> = [];
    let completed = 0;
    let failedCount = 0;
    let compressedCount = 0;
    let compressedOrigBytes = 0;
    let compressedNewBytes = 0;
    let cursor = 0;

    try {
      const worker = async () => {
        while (cursor < files.length && !controller.signal.aborted) {
          const idx = cursor++;
          const file = files[idx];
          try {
            const res = await uploadMediaWithProgress(file, undefined, { purpose }, controller.signal);
            if (controller.signal.aborted) break;
            if (res?.url) {
              if (
                res.wasCompressed &&
                typeof res.originalSize === 'number' &&
                typeof res.size === 'number' &&
                res.originalSize > res.size
              ) {
                compressedCount += 1;
                compressedOrigBytes += res.originalSize;
                compressedNewBytes += res.size;
              }
              const baseName = file.name.replace(/\.[^/.]+$/, '').slice(0, 50);
              const title = prefix
                ? files.length > 1
                  ? `${prefix.slice(0, 38)} (${idx + 1})`
                  : prefix.slice(0, 50)
                : baseName || (type === 'banner' ? `بنر #${idx + 1}` : `رمز #${idx + 1}`);
              uploadedResults.push({
                index: idx,
                type,
                title,
                imageUrl: res.url,
                ...(requiredRole ? { requiredRole } : {})
              });
            } else {
              failedCount += 1;
            }
          } catch (err: unknown) {
            if ((err instanceof Error && err.name === 'AbortError') || controller.signal.aborted) {
              break;
            }
            failedCount += 1;
          } finally {
            if (!controller.signal.aborted) {
              completed += 1;
              setBatchEmblemUpload({ type, current: completed, total: files.length });
            }
          }
        }
      };

      const concurrency = Math.min(2, files.length);
      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      if (controller.signal.aborted) return;

      uploadedResults.sort((a, b) => a.index - b.index);
      const itemsToSave = uploadedResults.map(({ index: _idx, ...rest }) => rest);

      if (itemsToSave.length > 0) {
        if (onAddEmblemsBatch) {
          onAddEmblemsBatch(itemsToSave);
        } else if (onAddEmblem) {
          itemsToSave.forEach((item) => onAddEmblem(item));
        }

        if (type === 'banner') {
          setBannerTitleInput('');
          setBannerUrlInput('');
        } else if (type === 'gift') {
          setGiftTitleInput('');
          setGiftUrlInput('');
        } else if (type === 'sticker') {
          setStickerTitleInput('');
          setStickerUrlInput('');
        } else if (type === 'emoji') {
          setEmojiTitleInput('');
          setEmojiUrlInput('');
        }

        if (failedCount > 0) {
          showToast(`تم رفع وإضافة ${itemsToSave.length} ملف بنجاح، وتعذر رفع ${failedCount} ملف`, 'info');
        } else if (compressedCount > 0) {
          const compMsg =
            compressedCount === 1
              ? `تم ضغط الصورة من ${formatMediaByteSize(compressedOrigBytes)} إلى ${formatMediaByteSize(compressedNewBytes)} بنفس الشكل الأصلي`
              : `تم رفع ${itemsToSave.length} ملف وضغط ${compressedCount} منها من ${formatMediaByteSize(compressedOrigBytes)} إلى ${formatMediaByteSize(compressedNewBytes)} بنفس الشكل الأصلي`;
          showToast(compMsg, 'success');
        } else if (!onAddEmblemsBatch) {
          showToast(`تم رفع وإضافة ${itemsToSave.length} عنصر إلى المكتبة بنجاح ✅`, 'success');
        }
      } else {
        showToast('فشل الرفع، حاول بعد قليل', 'error');
      }
    } finally {
      if (batchEmblemAbortRef.current === controller) {
        batchEmblemAbortRef.current = null;
        setBatchEmblemUpload(null);
      }
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-4 text-xs bg-white text-black text-right">
      {/* Header Banner */}
      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-purple-100 border border-purple-200 flex items-center justify-center text-purple-700">
              <Palette className="w-5 h-5 text-purple-700" />
            </div>
            <div>
              <h4 className="font-black text-sm text-black">
                نظام إدارة وعرض الرموز، الألقاب المصورة والوجوه التعبيرية 🎨
              </h4>
              <p className="text-[11px] text-slate-600 mt-0.5">
                التحكم الشامل ببنرات الأسوابر (500x50)، أيقونات الهدايا، الستيكرات، والفيسات المخصصة ذات الأكواد التسلسلية (ف1..ف10)
              </p>
            </div>
          </div>
          <span className="text-[10px] bg-purple-100 text-purple-800 border border-purple-300 px-2 py-0.5 rounded-full font-bold">
            إجمالي الأصول: {emblemsConfig.items.length}
          </span>
        </div>

        {/* Sub-tabs selector for the 5 sections */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1">
          <button
            type="button"
            onClick={() => setEmblemSubTab('branding')}
            className={`p-2.5 rounded-xl border text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-1 col-span-2 sm:col-span-1 ${
              emblemSubTab === 'branding'
                ? 'bg-amber-100 border-amber-500 text-black font-black shadow-sm ring-2 ring-amber-400'
                : 'bg-white border-slate-200 text-black hover:bg-slate-100'
            }`}
          >
            <div className="flex items-center gap-1 text-xs">
              <span>🦅</span>
              <span>هوية الصقر وبنر الشات</span>
            </div>
            <span className="text-[10px] text-amber-800 font-mono font-bold">
              (Falcon Branding)
            </span>
          </button>

          <button
            type="button"
            onClick={() => setEmblemSubTab('banners')}
            className={`p-2.5 rounded-xl border text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-1 ${
              emblemSubTab === 'banners'
                ? 'bg-amber-100 border-amber-500 text-black font-black shadow-sm ring-1 ring-amber-400'
                : 'bg-white border-slate-200 text-black hover:bg-slate-100'
            }`}
          >
            <div className="flex items-center gap-1 text-xs">
              <span>🖼️</span>
              <span>أيقونات السوابر</span>
            </div>
            <span className="text-[10px] text-amber-800 font-mono font-bold">
              (500x50 Banners) [{emblemsConfig.items.filter((i) => i.type === 'banner').length}]
            </span>
          </button>

          <button
            type="button"
            onClick={() => setEmblemSubTab('gifts')}
            className={`p-2.5 rounded-xl border text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-1 ${
              emblemSubTab === 'gifts'
                ? 'bg-rose-100 border-rose-500 text-black font-black shadow-sm ring-1 ring-rose-400'
                : 'bg-white border-slate-200 text-black hover:bg-slate-100'
            }`}
          >
            <div className="flex items-center gap-1 text-xs">
              <span>🎖️</span>
              <span>أيقونات الهدايا</span>
            </div>
            <span className="text-[10px] text-rose-700 font-mono font-bold">
              (Gift Icons) [{emblemsConfig.items.filter((i) => i.type === 'gift').length}]
            </span>
          </button>

          <button
            type="button"
            onClick={() => setEmblemSubTab('stickers')}
            className={`p-2.5 rounded-xl border text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-1 ${
              emblemSubTab === 'stickers'
                ? 'bg-indigo-100 border-indigo-500 text-black font-black shadow-sm ring-1 ring-indigo-400'
                : 'bg-white border-slate-200 text-black hover:bg-slate-100'
            }`}
          >
            <div className="flex items-center gap-1 text-xs">
              <span>🎭</span>
              <span>الستيكرات</span>
            </div>
            <span className="text-[10px] text-indigo-700 font-mono font-bold">
              (Stickers) [{emblemsConfig.items.filter((i) => i.type === 'sticker').length}]
            </span>
          </button>

          <button
            type="button"
            onClick={() => setEmblemSubTab('emojis')}
            className={`p-2.5 rounded-xl border text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-1 ${
              emblemSubTab === 'emojis'
                ? 'bg-purple-100 border-purple-500 text-black font-black shadow-sm ring-1 ring-purple-400'
                : 'bg-white border-slate-200 text-black hover:bg-slate-100'
            }`}
          >
            <div className="flex items-center gap-1 text-xs">
              <span>😊</span>
              <span>الفيسات المخصصة</span>
            </div>
            <span className="text-[10px] text-purple-700 font-mono font-bold">
              (ف1، ف2...) [{emblemsConfig.items.filter((i) => i.type === 'emoji').length}]
            </span>
          </button>
        </div>
      </div>

      {/* 0. أصول وهوية الصقر الرسمية */}
      {emblemSubTab === 'branding' && (
        <div className="space-y-4">
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-1.5 shadow-xs">
            <div className="font-black text-amber-900 flex items-center justify-between text-xs">
              <span className="flex items-center gap-2">
                <span className="text-base">🦅</span>
                <span>إدارة هوية شات حسان برو: بنر الشات، شعار الصقر، وأيقونة التطبيق</span>
              </span>
              <span className="text-[10px] bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full font-bold">
                أصول عامة للنظام 🌐
              </span>
            </div>
            <p className="text-[11px] text-slate-700 leading-relaxed">
              من هنا يمكنك رفع وتخصيص <strong className="text-amber-900 font-bold">بنر الشات الرئيسي (falcon_chat_banner)</strong>، و<strong className="text-amber-900 font-bold">شعار الصقر (falcon_avatar_icon)</strong>، و<strong className="text-amber-900 font-bold">أيقونة الشات والتطبيق (app_icon)</strong> التي تظهر في تبويب المتصفح، وشاشة الجوال الرئيسية (PWA)، والإشعارات.
            </p>
          </div>

          {/* 1. SECTION: falcon_chat_banner */}
          <div className="p-4 bg-white border border-slate-200 rounded-2xl space-y-3.5 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-800 font-bold">
                  🖼️
                </div>
                <div>
                  <h5 className="font-bold text-xs text-black">
                    خاصية رفع بنر الشات الرئيسي (falcon_chat_banner)
                  </h5>
                  <span className="text-[10px] text-slate-600">
                    المقاس الموصى به: 1200x570 بكسل (نسبة 2.1:1 تقريباً) - يدعم PNG, JPG, WebP, GIF
                  </span>
                </div>
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 font-mono">
                chat_banner
              </span>
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-bold text-slate-700 block">
                رابط بنر الشات المباشر أو الرفع من جهازك:
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="رابط صورة البنر أو اضغط زر الرفع..."
                  value={falconChatBannerInput}
                  onChange={(e) => setFalconChatBannerInput(e.target.value)}
                  className="flex-1 p-2 rounded-xl bg-white border border-slate-300 text-xs text-black outline-none focus:border-amber-500 font-mono"
                />
                <label className="px-3 py-2 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors shadow-md">
                  <Download className="w-3.5 h-3.5" />
                  <span>{isUploadingBanner ? 'جاري الرفع... ⏳' : 'رفع بنر 📁'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={isUploadingBanner}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) {
                        try {
                          falconBannerAbortRef.current?.abort();
                        } catch {}
                        const controller = new AbortController();
                        falconBannerAbortRef.current = controller;
                        setIsUploadingBanner(true);
                        showToast('جاري رفع بنر الشات falcon_chat_banner... ⏳', 'info');
                        uploadMediaWithProgress(file, undefined, { purpose: 'banner' }, controller.signal)
                          .then((res) => {
                            if (!controller.signal.aborted && res?.url) {
                              setFalconChatBannerInput(res.url);
                              const notice = formatUploadDestinationNotice(res, 'بنر الشات');
                              showToast(`${notice.text} — اضغط حفظ للتطبيق`, notice.type);
                            }
                          })
                          .catch((err) => {
                            if (err?.name !== 'AbortError') {
                              showToast('فشل رفع بنر الشات: ' + (err?.message || 'خطأ'), 'error');
                            }
                          })
                          .finally(() => {
                            if (falconBannerAbortRef.current === controller) {
                              falconBannerAbortRef.current = null;
                              setIsUploadingBanner(false);
                            }
                          });
                      }
                    }}
                  />
                </label>
                {isUploadingBanner && (
                  <button
                    type="button"
                    onClick={handleAbortFalconBanner}
                    className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer shrink-0 transition-colors"
                  >
                    إلغاء الرفع
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-bold text-amber-800 flex items-center justify-between">
                <span>معاينة حية لبنر الشات (falcon_chat_banner):</span>
                <span className="text-[10px] text-slate-600">محاكاة واجهة الجوال للهيدر</span>
              </div>
              <div className="relative w-full aspect-[2.1/1] max-w-md mx-auto rounded-xl overflow-hidden border border-amber-500/50 shadow-inner bg-gradient-to-br from-[#241a12] via-[#362517] to-[#120d09] flex flex-col justify-end p-3 text-right">
                {falconChatBannerInput?.trim() ? (
                  <img
                    src={optimizeCloudinaryImageUrl(falconChatBannerInput.trim(), { maxWidth: 300, quality: 'low' }) || falconChatBannerInput.trim()}
                    alt="falcon_chat_banner"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center text-slate-500 text-xs">
                    لا يوجد بنر محدد حالياً
                  </div>
                )}
                <div className="relative z-10 bg-gradient-to-t from-black/85 via-black/40 to-transparent -mx-3 -mb-3 p-3">
                  <div className="text-amber-300 font-black text-sm flex items-center justify-between">
                    <span>شات حسان برو 🦅</span>
                      <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-200 font-mono">
                      2026 Pro
                    </span>
                  </div>
                  <div className="text-white text-[10px] font-semibold truncate mt-0.5">
                    معاينة حية للبنر كما يراه الزوار والأعضاء
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setFalconChatBannerInput(DEFAULT_FALCON_CHAT_BANNER);
                  if (onUpdateFalconAssets) {
                    onUpdateFalconAssets({ falconChatBanner: DEFAULT_FALCON_CHAT_BANNER });
                  }
                  showToast('تمت إزالة بنر الشات بنجاح 🗑️', 'info');
                }}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-black border border-slate-300 text-xs font-bold cursor-pointer"
              >
                مسح البنر 🗑️
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!falconChatBannerInput.trim()) {
                    showToast('يرجى إدخال رابط البنر أو رفع صورة أولاً', 'error');
                    return;
                  }
                  if (onUpdateFalconAssets) {
                    onUpdateFalconAssets({ falconChatBanner: falconChatBannerInput.trim() });
                  }
                  showToast('تم حفظ وتطبيق بنر الشات falcon_chat_banner بنجاح 🦅🎉', 'success');
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-md"
              >
                <Check className="w-4 h-4" />
                <span>حفظ وتطبيق بنر الشات الآن 💾</span>
              </button>
            </div>
          </div>

          {/* 2. SECTION: falcon_avatar_icon */}
          <div className="p-4 bg-white border border-slate-200 rounded-2xl space-y-3.5 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-800 font-bold">
                  🦅
                </div>
                <div>
                  <h5 className="font-bold text-xs text-black">
                    خاصية رفع أيقونة وشعار الصقر الرسمية (falcon_avatar_icon)
                  </h5>
                  <span className="text-[10px] text-slate-600">
                    المقاس الموصى به: دائري أو مربع 200x200 (PNG شفاف، SVG، WebP، أو GIF متحرك)
                  </span>
                </div>
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 font-mono">
                avatar_icon
              </span>
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-bold text-slate-700 block">
                رابط أيقونة وشعار الصقر المباشر أو الرفع من جهازك:
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="رابط أيقونة الصقر أو اضغط زر الرفع..."
                  value={falconAvatarIconInput}
                  onChange={(e) => setFalconAvatarIconInput(e.target.value)}
                  className="flex-1 p-2 rounded-xl bg-white border border-slate-300 text-xs text-black outline-none focus:border-amber-500 font-mono"
                />
                <label className="px-3 py-2 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors shadow-md">
                  <Download className="w-3.5 h-3.5" />
                  <span>{isUploadingAvatar ? 'جاري الرفع... ⏳' : 'رفع أيقونة 📁'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={isUploadingAvatar}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) {
                        try {
                          falconAvatarAbortRef.current?.abort();
                        } catch {}
                        const controller = new AbortController();
                        falconAvatarAbortRef.current = controller;
                        setIsUploadingAvatar(true);
                        showToast('جاري رفع أيقونة الصقر falcon_avatar_icon... ⏳', 'info');
                        uploadMediaWithProgress(file, undefined, { purpose: 'avatar' }, controller.signal)
                          .then((res) => {
                            if (!controller.signal.aborted && res?.url) {
                              setFalconAvatarIconInput(res.url);
                              const notice = formatUploadDestinationNotice(res, 'أيقونة الصقر');
                              showToast(`${notice.text} — اضغط حفظ للتطبيق`, notice.type);
                            }
                          })
                          .catch((err) => {
                            if (err?.name !== 'AbortError') {
                              showToast('فشل رفع أيقونة الصقر: ' + (err?.message || 'خطأ'), 'error');
                            }
                          })
                          .finally(() => {
                            if (falconAvatarAbortRef.current === controller) {
                              falconAvatarAbortRef.current = null;
                              setIsUploadingAvatar(false);
                            }
                          });
                      }
                    }}
                  />
                </label>
                {isUploadingAvatar && (
                  <button
                    type="button"
                    onClick={handleAbortFalconAvatar}
                    className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer shrink-0 transition-colors"
                  >
                    إلغاء الرفع
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-bold text-amber-800 flex items-center justify-between">
                <span>معاينة حية لشعار وأيقونة الصقر (falcon_avatar_icon):</span>
                <span className="text-[10px] text-slate-600">تظهر في الهيدر، الملفات، والصورة الافتراضية</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-center gap-6">
                <div className="flex flex-col items-center gap-1">
                  <div className="w-12 h-12 rounded-full border-2 border-amber-500 shadow-md p-0.5 bg-slate-100 overflow-hidden flex items-center justify-center">
                    {falconAvatarIconInput?.trim() ? (
                      <img
                        src={optimizeCloudinaryImageUrl(falconAvatarIconInput, { isAvatar: true, maxWidth: 56, quality: 'low' }) || falconAvatarIconInput}
                        alt="falcon_avatar_icon"
                        className="w-full h-full object-cover rounded-full"
                      />
                    ) : (
                      <span className="text-[10px] text-slate-400 font-bold">فارغ</span>
                    )}
                  </div>
                  <span className="text-[9px] text-slate-600 font-bold">شعار الهيدر (48px)</span>
                </div>

                <div className="flex flex-col items-center gap-1">
                  <div className="w-20 h-20 rounded-full border-3 border-amber-500 shadow-xl p-1 bg-slate-100 overflow-hidden ring-2 ring-amber-400/40 flex items-center justify-center">
                    {falconAvatarIconInput?.trim() ? (
                      <img
                        src={optimizeCloudinaryImageUrl(falconAvatarIconInput, { isAvatar: true, maxWidth: 96, quality: 'low' }) || falconAvatarIconInput}
                        alt="falcon_avatar_icon"
                        className="w-full h-full object-cover rounded-full"
                      />
                    ) : (
                      <span className="text-xs text-slate-400 font-bold">ارفع شعاراً</span>
                    )}
                  </div>
                  <span className="text-[9px] text-amber-800 font-bold">الأيقونة الكبيرة (80px)</span>
                </div>

                <div className="flex flex-col items-center gap-1">
                  <div className="w-8 h-8 rounded-full border border-amber-500/80 shadow-xs p-0.5 bg-slate-100 overflow-hidden flex items-center justify-center">
                    {falconAvatarIconInput?.trim() ? (
                      <img
                        src={optimizeCloudinaryImageUrl(falconAvatarIconInput, { isAvatar: true, maxWidth: 40, quality: 'low' }) || falconAvatarIconInput}
                        alt="falcon_avatar_icon"
                        className="w-full h-full object-cover rounded-full"
                      />
                    ) : (
                      <span className="text-[8px] text-slate-400">—</span>
                    )}
                  </div>
                  <span className="text-[9px] text-slate-600 font-bold">فقاعة الشات (32px)</span>
                </div>
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setFalconAvatarIconInput(DEFAULT_FALCON_AVATAR_ICON);
                  if (onUpdateFalconAssets) {
                    onUpdateFalconAssets({ falconAvatarIcon: DEFAULT_FALCON_AVATAR_ICON });
                  }
                  showToast('تمت إزالة شعار الشات بنجاح 🗑️', 'info');
                }}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-black border border-slate-300 text-xs font-bold cursor-pointer"
              >
                مسح الشعار 🗑️
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!falconAvatarIconInput.trim()) {
                    showToast('يرجى إدخال رابط الأيقونة أو رفع صورة أولاً', 'error');
                    return;
                  }
                  if (onUpdateFalconAssets) {
                    onUpdateFalconAssets({ falconAvatarIcon: falconAvatarIconInput.trim() });
                  }
                  showToast('تم حفظ وتطبيق أيقونة الصقر falcon_avatar_icon بنجاح 🦅🎉', 'success');
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-md"
              >
                <Check className="w-4 h-4" />
                <span>حفظ وتطبيق أيقونة الصقر الآن 💾</span>
              </button>
            </div>
          </div>

          {/* 3. SECTION: app_icon (Browser Tab Favicon, Home Screen PWA Icon, Push Icon) */}
          <div className="p-4 bg-white border border-slate-200 rounded-2xl space-y-3.5 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-slate-900 border border-amber-400/60 flex items-center justify-center text-amber-400 font-bold">
                  📱
                </div>
                <div>
                  <h5 className="font-bold text-xs text-black">
                    أيقونة التطبيق والمتصفح (الشاشة الرئيسية وتبويب المتصفح - app_icon)
                  </h5>
                  <span className="text-[10px] text-slate-600">
                    المقاس الموصى به: مربع 512x512 أو 256x256 (PNG، SVG، WebP، JPG) — تُحدَّث تلقائياً في الجوال والمتصفح والإشعارات
                  </span>
                </div>
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-300 font-mono">
                app_icon
              </span>
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-bold text-slate-700 block">
                رابط صورة أيقونة التطبيق والمتصفح أو الرفع من جهازك:
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="رابط أيقونة التطبيق أو اضغط زر الرفع..."
                  value={appIconUrlInput}
                  onChange={(e) => setAppIconUrlInput(e.target.value)}
                  className="flex-1 p-2 rounded-xl bg-white border border-slate-300 text-xs text-black outline-none focus:border-amber-500 font-mono"
                />
                <label className="px-3 py-2 bg-gradient-to-r from-slate-800 to-slate-900 hover:from-slate-700 hover:to-slate-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors shadow-md">
                  <Download className="w-3.5 h-3.5" />
                  <span>{isUploadingAppIcon ? 'جاري الرفع... ⏳' : 'رفع أيقونة التطبيق 📁'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={isUploadingAppIcon}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) {
                        try {
                          appIconAbortRef.current?.abort();
                        } catch {}
                        const controller = new AbortController();
                        appIconAbortRef.current = controller;
                        setIsUploadingAppIcon(true);
                        showToast('جاري رفع أيقونة التطبيق app_icon... ⏳', 'info');
                        uploadMediaWithProgress(file, undefined, { purpose: 'avatar' }, controller.signal)
                          .then((res) => {
                            if (!controller.signal.aborted && res?.url) {
                              setAppIconUrlInput(res.url);
                              const notice = formatUploadDestinationNotice(res, 'أيقونة التطبيق');
                              showToast(`${notice.text} — اضغط حفظ للتطبيق`, notice.type);
                            }
                          })
                          .catch((err) => {
                            if (err?.name !== 'AbortError') {
                              showToast('فشل رفع أيقونة التطبيق: ' + (err?.message || 'خطأ'), 'error');
                            }
                          })
                          .finally(() => {
                            if (appIconAbortRef.current === controller) {
                              appIconAbortRef.current = null;
                              setIsUploadingAppIcon(false);
                            }
                          });
                      }
                    }}
                  />
                </label>
                {isUploadingAppIcon && (
                  <button
                    type="button"
                    onClick={handleAbortAppIcon}
                    className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer shrink-0 transition-colors"
                  >
                    إلغاء الرفع
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-bold text-slate-700 flex items-center justify-between gap-2 flex-wrap">
                <span>معاينة حية لأيقونة التطبيق والصورة الافتراضية للأعضاء:</span>
                <span className="text-[10px] text-slate-600">تشمل التثبيت، تبويب المتصفح، والصورة الافتراضية لأي عضو بدون صورة خاصة</span>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex flex-wrap items-center justify-center gap-6">
                <div className="flex flex-col items-center gap-1.5">
                  <div className="w-16 h-16 rounded-[18px] bg-[#020617] border border-slate-700 shadow-lg overflow-hidden flex items-center justify-center">
                    {appIconUrlInput?.trim() ? (
                      <img
                        src={optimizeCloudinaryImageUrl(appIconUrlInput, { isAvatar: true, maxWidth: 128, quality: 'best' }) || appIconUrlInput}
                        alt="أيقونة الشاشة الرئيسية"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-[10px] text-slate-400 font-bold">ارفع أيقونة</span>
                    )}
                  </div>
                  <span className="text-[9px] text-slate-700 font-bold">الشاشة الرئيسية (جوال)</span>
                </div>

                <div className="flex flex-col items-center gap-1.5">
                  <div className="px-3 py-2 rounded-t-xl bg-white border border-slate-300 shadow-xs flex items-center gap-2">
                    {appIconUrlInput?.trim() ? (
                      <img
                        src={optimizeCloudinaryImageUrl(appIconUrlInput, { isAvatar: true, maxWidth: 48, quality: 'best' }) || appIconUrlInput}
                        alt="أيقونة تبويب المتصفح"
                        className="w-5 h-5 rounded object-cover shrink-0"
                      />
                    ) : (
                      <span className="w-5 h-5 rounded bg-slate-200 border border-dashed border-slate-400 shrink-0" />
                    )}
                    <span className="text-[11px] font-bold text-slate-800 whitespace-nowrap">شات حسان برو</span>
                  </div>
                  <span className="text-[9px] text-slate-700 font-bold">تبويب المتصفح (Favicon)</span>
                </div>

                <div className="flex flex-col items-center gap-1.5">
                  <div className="w-12 h-12 rounded-xl bg-white border border-slate-300 shadow-sm overflow-hidden flex items-center justify-center">
                    {appIconUrlInput?.trim() ? (
                      <img
                        src={optimizeCloudinaryImageUrl(appIconUrlInput, { isAvatar: true, maxWidth: 96, quality: 'best' }) || appIconUrlInput}
                        alt="أيقونة الإشعارات"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-[9px] text-slate-400 font-bold">فارغ</span>
                    )}
                  </div>
                  <span className="text-[9px] text-slate-700 font-bold">الإشعارات والتثبيت</span>
                </div>

                <div className="flex flex-col items-center gap-1.5">
                  <div className="w-12 h-12 rounded-full bg-slate-900 border-2 border-amber-500/80 shadow-sm overflow-hidden flex items-center justify-center">
                    {appIconUrlInput?.trim() ? (
                      <img
                        src={optimizeCloudinaryImageUrl(appIconUrlInput, { isAvatar: true, maxWidth: 96, quality: 'best' }) || appIconUrlInput}
                        alt="الصورة الافتراضية للأعضاء"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-[9px] text-slate-300 font-bold">افتراضي</span>
                    )}
                  </div>
                  <span className="text-[9px] text-slate-700 font-bold">الصورة الافتراضية للأعضاء</span>
                </div>
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setAppIconUrlInput(DEFAULT_APP_ICON);
                  if (onUpdateFalconAssets) {
                    onUpdateFalconAssets({ appIconUrl: DEFAULT_APP_ICON });
                  }
                  showToast('تمت إزالة أيقونة التطبيق بنجاح 🗑️', 'info');
                }}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-black border border-slate-300 text-xs font-bold cursor-pointer"
              >
                مسح الأيقونة 🗑️
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!appIconUrlInput.trim()) {
                    showToast('يرجى إدخال رابط الأيقونة أو رفع صورة أولاً', 'error');
                    return;
                  }
                  if (onUpdateFalconAssets) {
                    onUpdateFalconAssets({ appIconUrl: appIconUrlInput.trim() });
                  }
                  showToast('تم حفظ وتطبيق أيقونة الشات والتطبيق app_icon بنجاح 📱✨', 'success');
                }}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-md"
              >
                <Check className="w-4 h-4" />
                <span>حفظ وتطبيق أيقونة التطبيق الآن 💾</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 1. أيقونات السوابر */}
      {emblemSubTab === 'banners' && (
        <div className="space-y-4">
          <MemberChatMediaSizeCard
            memberBannerScale={memberBannerScale}
            memberAvatarScale={memberAvatarScale}
            onChangeMemberMediaScale={onChangeMemberMediaScale}
            showToast={showToast}
          />

          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-1">
            <div className="font-bold text-amber-900 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <span>🖼️</span>
                <span>معايير سوابر وبنرات الأسماء المصورة (500x50)</span>
              </span>
              <span className="text-[10px] bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded font-mono font-bold">
                PNG شفاف / GIF متحرك
              </span>
            </div>
            <p className="text-[11px] text-slate-700 leading-relaxed">
              هذه البطاقات المصورة بمقاس <strong className="text-amber-900 font-mono font-bold">500x50 بكسل</strong> تحل محل الاسم النصي للعضو في قائمة المتواجدين بالكامل، وتظهر في الملف الشخصي لاختيار أحدها وتثبيته.
            </p>
          </div>

          <div className="p-3.5 bg-white border border-slate-200 rounded-xl space-y-3 shadow-xs">
            <div className="font-bold text-black flex items-center gap-1.5 text-xs">
              <PlusCircle className="w-4 h-4 text-amber-700" />
              <span>إضافة وتخزين بنر / سوابر جديد (500x50)</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  اسم / عنوان البنر (لتمييزه في القائمة):
                </label>
                <input
                  type="text"
                  placeholder="مثال: سوابر المدير العام الذهبي"
                  value={bannerTitleInput}
                  onChange={(e) => setBannerTitleInput(e.target.value)}
                  className="w-full p-2 rounded-xl bg-white border border-slate-300 text-xs text-black outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  تقييد العضو أو الرتبة (اختياري):
                </label>
                <select
                  value={bannerRoleInput}
                  onChange={(e) => setBannerRoleInput(e.target.value)}
                  className="w-full p-2 rounded-xl bg-white border border-slate-300 text-xs text-black outline-none focus:border-amber-500"
                >
                  <option value="all">متاح للجميع</option>
                  <option value="admin">مدير النظام (Admin) فقط</option>
                  <option value="super">مشرف سوبر (Super) فما فوق</option>
                  <option value="member">الأعضاء المسجلين فقط</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-700 block mb-1">
                رابط الصورة المباشر أو الرفع من الجهاز (PNG شفاف أو GIF متحرك):
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  placeholder="https://example.com/banner_500x50.png أو data:image/..."
                  value={bannerUrlInput}
                  onChange={(e) => setBannerUrlInput(e.target.value)}
                  className="flex-1 min-w-[180px] p-2 rounded-xl bg-white border border-slate-300 text-xs text-black outline-none focus:border-amber-500 font-mono"
                />
                <label className="px-3 py-2 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-xl text-xs font-bold text-amber-800 flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors">
                  <Download className="w-3.5 h-3.5" />
                  <span>{singleEmblemUploading === 'banner' ? 'جارٍ الرفع...' : 'رفع ملف أو عدة ملفات 📁'}</span>
                  <input
                    type="file"
                    accept="image/png,image/gif,image/jpeg,image/webp,image/svg+xml"
                    multiple
                    disabled={Boolean(batchEmblemUpload) || singleEmblemUploading === 'banner'}
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      e.target.value = '';
                      if (files.length === 0) return;
                      if (files.length === 1) {
                        const file = files[0];
                        handleSingleEmblemUpload('banner', file, 'البنر', (url, res) => {
                          setBannerUrlInput(url);
                          if (!bannerTitleInput) {
                            setBannerTitleInput(file.name.replace(/\.[^/.]+$/, ''));
                          }
                          const notice = formatUploadDestinationNotice(res, 'البنر');
                          showToast(res.wasCompressed ? notice.text : `${notice.text} — جاهز للحفظ`, notice.type);
                        });
                      } else {
                        handleBatchEmblemFiles('banner', files, {
                          titlePrefix: bannerTitleInput,
                          requiredRole: bannerRoleInput
                        });
                      }
                    }}
                  />
                </label>
                {singleEmblemUploading === 'banner' && (
                  <button
                    type="button"
                    onClick={handleAbortSingleEmblem}
                    className="px-2.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer shrink-0 transition-colors"
                  >
                    إلغاء الرفع
                  </button>
                )}
                <label className="px-3 py-2 bg-amber-100 hover:bg-amber-200 border border-amber-400 rounded-xl text-xs font-black text-amber-950 flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors">
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {batchEmblemUpload?.type === 'banner'
                      ? `جاري الرفع (${batchEmblemUpload.current}/${batchEmblemUpload.total})...`
                      : 'رفع عدة بنرات دفعة واحدة ✨'}
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/gif,image/jpeg,image/webp,image/svg+xml"
                    multiple
                    disabled={Boolean(batchEmblemUpload)}
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      e.target.value = '';
                      if (files.length > 0) {
                        handleBatchEmblemFiles('banner', files, {
                          titlePrefix: bannerTitleInput,
                          requiredRole: bannerRoleInput
                        });
                      }
                    }}
                  />
                </label>
              </div>
            </div>

            {batchEmblemUpload?.type === 'banner' && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-amber-900">
                  <span>جاري رفع وإضافة البنرات للمكتبة ({batchEmblemUpload.current} / {batchEmblemUpload.total})...</span>
                  <button
                    type="button"
                    onClick={handleAbortBatchEmblems}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-black cursor-pointer shrink-0 transition-colors"
                  >
                    إلغاء الرفع
                  </button>
                </div>
                <div className="w-full h-2 rounded-full bg-amber-200 overflow-hidden">
                  <div
                    className="h-full bg-amber-600 transition-[width] duration-200"
                    style={{
                      width: `${Math.round((batchEmblemUpload.current / batchEmblemUpload.total) * 100)}%`
                    }}
                  />
                </div>
              </div>
            )}

            {bannerUrlInput?.trim() && (
              <div className="p-2.5 bg-slate-50 rounded-xl border border-amber-300 space-y-1">
                <div className="text-[10px] text-amber-800 font-bold">معاينة البنر الحالية (عرض كامل بمقاس 500x50):</div>
                <div className="w-full max-w-[500px] h-[50px] mx-auto bg-slate-100 border border-slate-200 rounded-lg flex items-center justify-center overflow-hidden">
                  <img
                    src={optimizeCloudinaryImageUrl(bannerUrlInput.trim(), { maxWidth: 220, quality: 'low' }) || bannerUrlInput.trim()}
                    alt="Preview"
                    className="w-full h-full object-contain"
                  />
                </div>
              </div>
            )}

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (!bannerUrlInput.trim()) {
                    showToast('يرجى إدخال رابط البنر أو رفع ملف الصورة أولاً', 'error');
                    return;
                  }
                  if (onAddEmblem) {
                    onAddEmblem({
                      type: 'banner',
                      title: bannerTitleInput.trim() || 'سوابر مصور 500x50',
                      imageUrl: bannerUrlInput.trim(),
                      requiredRole: bannerRoleInput
                    });
                    setBannerTitleInput('');
                    setBannerUrlInput('');
                    showToast('تمت إضافة البنر/السوابر إلى النظام بنجاح 🖼️', 'success');
                  }
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-md"
              >
                <PlusCircle className="w-4 h-4" />
                <span>حفظ البنر في مكتبة السوابر 💾</span>
              </button>
            </div>
          </div>

          {/* Banners Gallery */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="font-bold text-black text-xs">
                مكتبة السوابر والبنرات الجاهزة للاختيار ({emblemsConfig.items.filter((i) => i.type === 'banner').length}):
              </div>
              <input
                type="text"
                placeholder="بحث في البنرات..."
                value={bannerSearchQuery}
                onChange={(e) => setBannerSearchQuery(e.target.value)}
                className="p-1.5 rounded-lg bg-white border border-slate-300 text-xs text-black outline-none w-44"
              />
            </div>

            <div className="space-y-2.5">
              {emblemsConfig.items
                .filter((item) => item.type === 'banner')
                .filter((item) =>
                  bannerSearchQuery
                    ? item.title.toLowerCase().includes(bannerSearchQuery.toLowerCase())
                    : true
                )
                .map((banner) => (
                  <div
                    key={banner.id}
                    className="p-3 bg-white border border-slate-200 hover:border-amber-400 rounded-xl space-y-2 transition-colors shadow-xs"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-black">{banner.title}</span>
                        <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-900 text-[10px] font-mono border border-amber-300">
                          500x50
                        </span>
                        {banner.requiredRole && banner.requiredRole !== 'all' && (
                          <span className="px-1.5 py-0.2 rounded bg-purple-100 text-purple-800 border border-purple-200 text-[10px]">
                            {banner.requiredRole}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            openPromptDialog(
                              'إسناد بنر لعضو',
                              `أدخل اسم العضو المراد إسناد بنر [${banner.title}] له:`,
                              '',
                              (target) => {
                                if (target && target.trim()) {
                                  if (onAssignMemberBanner) {
                                    onAssignMemberBanner(target.trim(), banner.imageUrl);
                                  }
                                  showToast(`تم إسناد البنر بنجاح للعضو [${target.trim()}] 🎯`, 'success');
                                }
                              },
                              'اسم العضو'
                            );
                          }}
                          className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer shadow-xs"
                          title="إسناد هذا البنر لعضو محدد فوراً"
                        >
                          <span>إسناد لعضو 🎯</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(banner.imageUrl)
                              .then(() => showToast('تم نسخ مسار البنر بنجاح 📋', 'info'))
                              .catch(() => showToast('تعذر النسخ التلقائي — انسخ الرابط يدوياً', 'error'));
                          }}
                          className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-black border border-slate-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                          title="نسخ مسار الصورة"
                        >
                          <Copy className="w-3 h-3" />
                          <span>نسخ الرابط</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (onDeleteEmblem) {
                              onDeleteEmblem(banner.id);
                            }
                          }}
                          className="px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                          title="حذف هذا البنر"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>حذف</span>
                        </button>
                      </div>
                    </div>

                    <div className="w-full max-w-[500px] h-[50px] bg-slate-100 rounded-lg border border-slate-200 flex items-center justify-center overflow-hidden p-0.5">
                      {banner.imageUrl?.trim() && (
                        <img
                          src={optimizeCloudinaryImageUrl(banner.imageUrl.trim(), { maxWidth: 150, quality: 'low' }) || banner.imageUrl.trim()}
                          alt={banner.title}
                          className="w-full h-full object-contain"
                          loading="lazy"
                          decoding="async"
                        />
                      )}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* 2. أيقونات الهدايا والأوسمة */}
      {emblemSubTab === 'gifts' && (
        <div className="space-y-4">
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-1">
            <div className="font-bold text-rose-900 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <span>🎖️</span>
                <span>أيقونات الهدايا والأوسمة الشرفية</span>
              </span>
              <span className="text-[10px] bg-rose-100 text-rose-800 border border-rose-300 px-2 py-0.5 rounded font-bold">
                تكريم وتمييز الأعضاء
              </span>
            </div>
            <p className="text-[11px] text-slate-700 leading-relaxed">
              تظهر هذه الأيقونات المصغرة بجانب اسم العضو أو لقبه المصور في <strong className="text-rose-900 font-bold">قائمة المتواجدين</strong> للتكريم والتمييز الإداري.
            </p>
          </div>

          <div className="p-3.5 bg-rose-50/60 border border-rose-200 rounded-xl space-y-3">
            <div className="font-bold text-rose-900 flex items-center gap-1.5 text-xs">
              <Award className="w-4 h-4 text-rose-700" />
              <span>منح وتثبيت وسام / هدية تكريمية لعضو مباشرة</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  اختر العضو المراد تكريمه:
                </label>
                <select
                  value={grantTargetMember}
                  onChange={(e) => setGrantTargetMember(e.target.value)}
                  className="w-full p-2 rounded-xl bg-white border border-slate-300 text-xs text-black outline-none focus:border-rose-500"
                >
                  <option value="">-- اختر العضو من القائمة --</option>
                  {allRegisteredMembers.map((m) => (
                    <option key={m.username} value={m.username}>
                      {m.username} ({m.role}) {m.flag}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  اختر أيقونة الهدية / الوسام:
                </label>
                <select
                  value={grantSelectedGiftUrl}
                  onChange={(e) => setGrantSelectedGiftUrl(e.target.value)}
                  className="w-full p-2 rounded-xl bg-white border border-slate-300 text-xs text-black outline-none focus:border-rose-500"
                >
                  <option value="">-- اختر الهدية من المكتبة --</option>
                  {emblemsConfig.items
                    .filter((i) => i.type === 'gift')
                    .map((g) => (
                      <option key={g.id} value={g.imageUrl}>
                        {g.title}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="pt-1 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (!grantTargetMember) {
                    showToast('يرجى اختيار العضو المراد تكريمه', 'error');
                    return;
                  }
                  if (!grantSelectedGiftUrl) {
                    showToast('يرجى اختيار الهدية أو الوسام', 'error');
                    return;
                  }
                  if (onGrantMemberGift) {
                    const giftObj = emblemsConfig.items.find((i) => i.imageUrl === grantSelectedGiftUrl);
                    onGrantMemberGift(grantTargetMember, grantSelectedGiftUrl, giftObj?.title || 'وسام');
                    showToast(`تم منح الوسام التكريمي لـ [${grantTargetMember}] بنجاح 🎖️`, 'success');
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-md"
              >
                <Award className="w-4 h-4" />
                <span>منح الوسام الآن بجانب اسم العضو 🎖️</span>
              </button>
            </div>

            {(() => {
              if (!grantTargetMember || !onRemoveMemberGift) return null;
              const targetMemberObj = allRegisteredMembers.find(
                (m) => m.username.toLowerCase() === grantTargetMember.toLowerCase()
              );
              const existingBadges = Array.isArray(targetMemberObj?.giftBadges)
                ? targetMemberObj.giftBadges.filter(Boolean)
                : [];
              if (existingBadges.length === 0) return null;
              return (
                <div className="pt-2 border-t border-rose-200/80 space-y-1.5">
                  <div className="text-[11px] font-bold text-rose-900">
                    الأوسمة المثبتة حالياً لدى [{targetMemberObj?.username || grantTargetMember}] ({existingBadges.length}):
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {existingBadges.map((badgeUrl, idx) => {
                      const matchedItem = emblemsConfig.items.find((i) => i.imageUrl === badgeUrl);
                      return (
                        <div
                          key={`${badgeUrl}-${idx}`}
                          className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white border border-rose-300 shadow-2xs"
                        >
                          <img
                            src={optimizeCloudinaryImageUrl(badgeUrl, { maxWidth: 32, quality: 'low' }) || badgeUrl}
                            alt={matchedItem?.title || 'وسام'}
                            className="w-5 h-5 object-contain"
                          />
                          <span className="text-[10px] font-bold text-slate-800 max-w-[110px] truncate">
                            {matchedItem?.title || 'وسام تكريمي'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              onRemoveMemberGift(targetMemberObj?.username || grantTargetMember, badgeUrl);
                              showToast(`تمت إزالة الوسام من [${targetMemberObj?.username || grantTargetMember}]`, 'info');
                            }}
                            className="px-1.5 py-0.5 rounded bg-rose-100 hover:bg-rose-600 text-rose-700 hover:text-white text-[10px] font-black cursor-pointer transition-colors"
                            title="إزالة هذا الوسام من العضو"
                          >
                            إزالة ✕
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>

          <div className="p-3.5 bg-white border border-slate-200 rounded-xl space-y-3 shadow-xs">
            <div className="font-bold text-black flex items-center gap-1.5 text-xs">
              <PlusCircle className="w-4 h-4 text-rose-700" />
              <span>رفع وتخزين أيقونة هدية أو وسام جديد</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  اسم / مسمى الوسام:
                </label>
                <input
                  type="text"
                  placeholder="مثال: وسام الصقر الذهبي"
                  value={giftTitleInput}
                  onChange={(e) => setGiftTitleInput(e.target.value)}
                  className="w-full p-2 rounded-xl bg-white border border-slate-300 text-xs text-black outline-none focus:border-rose-500"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  رابط الصورة المباشر أو الرفع من الجهاز (فردي أو متعدد):
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    placeholder="رابط الصورة المباشر..."
                    value={giftUrlInput}
                    onChange={(e) => setGiftUrlInput(e.target.value)}
                    className="flex-1 min-w-[160px] p-2 rounded-xl bg-white border border-slate-300 text-xs text-black outline-none focus:border-rose-500 font-mono"
                  />
                  <label className="px-3 py-2 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-xl text-xs font-bold text-rose-800 flex items-center gap-1.5 cursor-pointer shrink-0">
                    <Download className="w-3.5 h-3.5" />
                    <span>{singleEmblemUploading === 'gift' ? 'جارٍ الرفع...' : 'رفع 📁'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={Boolean(batchEmblemUpload) || singleEmblemUploading === 'gift'}
                      className="hidden"
                      onChange={(e) => {
                        const files = Array.from(e.target.files || []);
                        e.target.value = '';
                        if (files.length === 0) return;
                        if (files.length === 1) {
                          const file = files[0];
                          handleSingleEmblemUpload('gift', file, 'الهدية/الوسام', (url, res) => {
                            setGiftUrlInput(url);
                            if (!giftTitleInput) {
                              setGiftTitleInput(file.name.replace(/\.[^/.]+$/, ''));
                            }
                            const notice = formatUploadDestinationNotice(res, 'الهدية');
                            showToast(notice.text, notice.type);
                          });
                        } else {
                          handleBatchEmblemFiles('gift', files, {
                            titlePrefix: giftTitleInput
                          });
                        }
                      }}
                    />
                  </label>
                  {singleEmblemUploading === 'gift' && (
                    <button
                      type="button"
                      onClick={handleAbortSingleEmblem}
                      className="px-2.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer shrink-0 transition-colors"
                    >
                      إلغاء الرفع
                    </button>
                  )}
                  <label className="px-3 py-2 bg-rose-100 hover:bg-rose-200 border border-rose-400 rounded-xl text-xs font-black text-rose-950 flex items-center gap-1.5 cursor-pointer shrink-0">
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {batchEmblemUpload?.type === 'gift'
                        ? `جاري الرفع (${batchEmblemUpload.current}/${batchEmblemUpload.total})...`
                        : 'رفع عدة هدايا دفعة واحدة ✨'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={Boolean(batchEmblemUpload)}
                      className="hidden"
                      onChange={(e) => {
                        const files = Array.from(e.target.files || []);
                        e.target.value = '';
                        if (files.length > 0) {
                          handleBatchEmblemFiles('gift', files, {
                            titlePrefix: giftTitleInput
                          });
                        }
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>

            {batchEmblemUpload?.type === 'gift' && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-300 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-rose-900">
                  <span>جاري رفع وإضافة الهدايا والأوسمة للمكتبة ({batchEmblemUpload.current} / {batchEmblemUpload.total})...</span>
                  <button
                    type="button"
                    onClick={handleAbortBatchEmblems}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-black cursor-pointer shrink-0 transition-colors"
                  >
                    إلغاء الرفع
                  </button>
                </div>
                <div className="w-full h-2 rounded-full bg-rose-200 overflow-hidden">
                  <div
                    className="h-full bg-rose-600 transition-[width] duration-200"
                    style={{
                      width: `${Math.round((batchEmblemUpload.current / batchEmblemUpload.total) * 100)}%`
                    }}
                  />
                </div>
              </div>
            )}

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (!giftUrlInput.trim()) {
                    showToast('يرجى إدخال رابط الهدية أو رفع صورة أولاً', 'error');
                    return;
                  }
                  if (onAddEmblem) {
                    onAddEmblem({
                      type: 'gift',
                      title: giftTitleInput.trim() || 'هدية تكريمية',
                      imageUrl: giftUrlInput.trim()
                    });
                    setGiftTitleInput('');
                    setGiftUrlInput('');
                    showToast('تمت إضافة الهدية إلى مكتبة الأوسمة بنجاح 🎖️', 'success');
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-md"
              >
                <PlusCircle className="w-4 h-4" />
                <span>حفظ في مكتبة الهدايا 💾</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="font-bold text-black text-xs">
              مكتبة أيقونات الهدايا والأوسمة المتاحة ({emblemsConfig.items.filter((i) => i.type === 'gift').length}):
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {emblemsConfig.items
                .filter((item) => item.type === 'gift')
                .map((gift) => (
                  <div
                    key={gift.id}
                    className="p-2.5 bg-white border border-slate-200 hover:border-rose-400 rounded-xl flex items-center justify-between gap-2 shadow-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {gift.imageUrl?.trim() && (
                        <img
                          src={optimizeCloudinaryImageUrl(gift.imageUrl.trim(), { maxWidth: 44, quality: 'low' }) || gift.imageUrl.trim()}
                          alt={gift.title}
                          loading="lazy"
                          decoding="async"
                          className="w-8 h-8 rounded-lg object-contain bg-slate-100 border border-slate-200 p-0.5"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="font-bold text-black text-xs truncate">
                          {gift.title}
                        </div>
                        <div className="text-[10px] text-slate-600">وسام شرفي</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setGrantSelectedGiftUrl(gift.imageUrl);
                          showToast(`تم اختيار [${gift.title}] لمنحه لعضو من أعلى الصفحة 🎖️`, 'info');
                        }}
                        className="px-2 py-1 rounded bg-rose-100 hover:bg-rose-600 text-rose-800 hover:text-white border border-rose-200 text-[10px] font-bold cursor-pointer transition-colors"
                        title="اختيار لمنحه لعضو"
                      >
                        منح
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (onDeleteEmblem) onDeleteEmblem(gift.id);
                        }}
                        className="p-1 rounded bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-700 border border-slate-200 cursor-pointer"
                        title="حذف"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* 3. الستيكرات */}
      {emblemSubTab === 'stickers' && (
        <div className="space-y-4">
          <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl space-y-1">
            <div className="font-bold text-indigo-900 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <span>🎭</span>
                <span>حزم الملصقات التعبيرية (Stickers) للشات</span>
              </span>
              <span className="text-[10px] bg-indigo-100 text-indigo-800 border border-indigo-300 px-2 py-0.5 rounded font-bold">
                إرسال فوري بالمحادثة
              </span>
            </div>
            <p className="text-[11px] text-slate-700 leading-relaxed">
              تظهر هذه الملصقات في شريط ملصقات المحادثة، ويمكن للأعضاء النقر عليها لإرسالها فوراً كصور تعبيرية مبهجة داخل شاشات المحادثة (العامة، الحائط، والخاص).
            </p>
          </div>

          <div className="p-3.5 bg-white border border-slate-200 rounded-xl space-y-3 shadow-xs">
            <div className="font-bold text-black flex items-center gap-1.5 text-xs">
              <PlusCircle className="w-4 h-4 text-indigo-700" />
              <span>إضافة وتخزين ملصق شات جديد (Sticker)</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  اسم / عبارة الملصق:
                </label>
                <input
                  type="text"
                  placeholder="مثال: يا هلا ومسهلا"
                  value={stickerTitleInput}
                  onChange={(e) => setStickerTitleInput(e.target.value)}
                  className="w-full p-2 rounded-xl bg-white border border-slate-300 text-xs text-black outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  رابط الملصق أو الرفع من الجهاز (فردي أو متعدد):
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    placeholder="رابط الصورة أو GIF..."
                    value={stickerUrlInput}
                    onChange={(e) => setStickerUrlInput(e.target.value)}
                    className="flex-1 min-w-[160px] p-2 rounded-xl bg-white border border-slate-300 text-xs text-black outline-none focus:border-indigo-500 font-mono"
                  />
                  <label className="px-3 py-2 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-xl text-xs font-bold text-indigo-800 flex items-center gap-1.5 cursor-pointer shrink-0">
                    <Download className="w-3.5 h-3.5" />
                    <span>{singleEmblemUploading === 'sticker' ? 'جارٍ الرفع...' : 'رفع 📁'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={Boolean(batchEmblemUpload) || singleEmblemUploading === 'sticker'}
                      className="hidden"
                      onChange={(e) => {
                        const files = Array.from(e.target.files || []);
                        e.target.value = '';
                        if (files.length === 0) return;
                        if (files.length === 1) {
                          const file = files[0];
                          handleSingleEmblemUpload('sticker', file, 'الملصق', (url, res) => {
                            setStickerUrlInput(url);
                            if (!stickerTitleInput) {
                              setStickerTitleInput(file.name.replace(/\.[^/.]+$/, ''));
                            }
                            const notice = formatUploadDestinationNotice(res, 'الملصق');
                            showToast(notice.text, notice.type);
                          });
                        } else {
                          handleBatchEmblemFiles('sticker', files, {
                            titlePrefix: stickerTitleInput
                          });
                        }
                      }}
                    />
                  </label>
                  {singleEmblemUploading === 'sticker' && (
                    <button
                      type="button"
                      onClick={handleAbortSingleEmblem}
                      className="px-2.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer shrink-0 transition-colors"
                    >
                      إلغاء الرفع
                    </button>
                  )}
                  <label className="px-3 py-2 bg-indigo-100 hover:bg-indigo-200 border border-indigo-400 rounded-xl text-xs font-black text-indigo-950 flex items-center gap-1.5 cursor-pointer shrink-0">
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {batchEmblemUpload?.type === 'sticker'
                        ? `جاري الرفع (${batchEmblemUpload.current}/${batchEmblemUpload.total})...`
                        : 'رفع عدة ستيكرات دفعة واحدة ✨'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={Boolean(batchEmblemUpload)}
                      className="hidden"
                      onChange={(e) => {
                        const files = Array.from(e.target.files || []);
                        e.target.value = '';
                        if (files.length > 0) {
                          handleBatchEmblemFiles('sticker', files, {
                            titlePrefix: stickerTitleInput
                          });
                        }
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>

            {batchEmblemUpload?.type === 'sticker' && (
              <div className="p-2.5 rounded-xl bg-indigo-50 border border-indigo-300 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-indigo-900">
                  <span>جاري رفع وإضافة الستيكرات للمكتبة ({batchEmblemUpload.current} / {batchEmblemUpload.total})...</span>
                  <button
                    type="button"
                    onClick={handleAbortBatchEmblems}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-black cursor-pointer shrink-0 transition-colors"
                  >
                    إلغاء الرفع
                  </button>
                </div>
                <div className="w-full h-2 rounded-full bg-indigo-200 overflow-hidden">
                  <div
                    className="h-full bg-indigo-600 transition-[width] duration-200"
                    style={{
                      width: `${Math.round((batchEmblemUpload.current / batchEmblemUpload.total) * 100)}%`
                    }}
                  />
                </div>
              </div>
            )}

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (!stickerUrlInput.trim()) {
                    showToast('يرجى إدخال رابط الملصق أو رفع صورة', 'error');
                    return;
                  }
                  if (onAddEmblem) {
                    onAddEmblem({
                      type: 'sticker',
                      title: stickerTitleInput.trim() || 'ملصق شات',
                      imageUrl: stickerUrlInput.trim()
                    });
                    setStickerTitleInput('');
                    setStickerUrlInput('');
                    showToast('تمت إضافة الملصق بنجاح إلى حزم الشات 🎭', 'success');
                  }
                }}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-md"
              >
                <PlusCircle className="w-4 h-4" />
                <span>حفظ الملصق في المكتبة 💾</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="font-bold text-black text-xs">
              حزم الملصقات المتوفرة للشات ({emblemsConfig.items.filter((i) => i.type === 'sticker').length}):
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
              {emblemsConfig.items
                .filter((item) => item.type === 'sticker')
                .map((sticker) => (
                  <div
                    key={sticker.id}
                    className="p-3 bg-white border border-slate-200 hover:border-indigo-400 rounded-xl flex flex-col items-center justify-between gap-2 text-center shadow-xs"
                  >
                    <div className="w-20 h-20 flex items-center justify-center bg-slate-100 rounded-lg border border-slate-200 p-1">
                      {sticker.imageUrl?.trim() && (
                        <img
                          src={optimizeCloudinaryImageUrl(sticker.imageUrl.trim(), { maxWidth: 72, quality: 'low' }) || sticker.imageUrl.trim()}
                          alt={sticker.title}
                          loading="lazy"
                          decoding="async"
                          className="max-w-full max-h-full object-contain"
                        />
                      )}
                    </div>

                    <div className="font-bold text-black text-xs truncate max-w-full">
                      {sticker.title}
                    </div>

                    <div className="flex items-center gap-2 w-full pt-1 border-t border-slate-200">
                      <button
                        type="button"
                        onClick={() => {
                          onAdminAction('broadcastMessage', undefined, `[ملصق]: ${sticker.title}`);
                          showToast(`تم إرسال الملصق [${sticker.title}] تجريبياً للشات 🎭`, 'success');
                        }}
                        className="flex-1 py-1 rounded bg-indigo-100 hover:bg-indigo-600 text-indigo-800 hover:text-white border border-indigo-200 text-[10px] font-bold cursor-pointer transition-colors"
                      >
                        إرسال للشات
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (onDeleteEmblem) onDeleteEmblem(sticker.id);
                        }}
                        className="p-1 rounded bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-700 border border-slate-200 cursor-pointer"
                        title="حذف"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* 4. الفيسات المخصصة */}
      {emblemSubTab === 'emojis' && (
        <div className="space-y-4">
          <div className="p-3 bg-purple-50 border border-purple-200 rounded-xl space-y-1">
            <div className="font-bold text-purple-900 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <span>😊</span>
                <span>نظام الفيسات المخصصة والاستبدال الآلي (Emoji Parser)</span>
              </span>
              <span className="text-[10px] bg-purple-100 text-purple-800 border border-purple-300 px-2 py-0.5 rounded font-mono font-bold">
                ترقيم تسلسلي تصاعدي
              </span>
            </div>
            <p className="text-[11px] text-slate-700 leading-relaxed">
              عند رفع أي صورة في هذا القسم، <strong className="text-purple-900 font-bold">يولد النظام تلقائياً رقماً تسلسلياً واختصاراً نصياً لها يبدأ تصاعدياً من &quot;ف1&quot;</strong>. عند كتابة الكود داخل أي رسالة يتم استبداله فوراً بصورة الفيس مع الحفاظ على سلامة النص.
            </p>
          </div>

          <div className="p-3.5 bg-white border border-slate-200 rounded-xl space-y-2.5 shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="font-bold text-black text-xs flex items-center gap-1.5">
                <Zap className="w-4 h-4 text-amber-700" />
                <span>ضبط الحجم الافتراضي لعرض الفيسات داخل الرسائل:</span>
              </div>
              <span className="text-[10px] text-slate-600">
                الحجم الحالي: {emblemsConfig.emojiSize === 'small' ? 'صغير (24px)' : emblemsConfig.emojiSize === 'large' ? 'كبير (44px)' : 'افتراضي (32px)'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  if (onUpdateEmojiSize) onUpdateEmojiSize('small');
                  showToast('تم ضبط حجم الفيسات داخل الرسائل إلى صغير (24px) 📏', 'info');
                }}
                className={`p-2.5 rounded-xl border text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-1 ${
                  emblemsConfig.emojiSize === 'small'
                    ? 'bg-amber-100 border-amber-500 text-black font-black shadow-sm ring-1 ring-amber-400'
                    : 'bg-slate-50 border-slate-200 text-black hover:bg-slate-100'
                }`}
              >
                <span className="text-xs font-bold">صغير (Small)</span>
                <span className="text-[10px] text-slate-600 font-mono">24x24 بكسل</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (onUpdateEmojiSize) onUpdateEmojiSize('default');
                  showToast('تم ضبط حجم الفيسات داخل الرسائل إلى افتراضي (32px) 📏', 'info');
                }}
                className={`p-2.5 rounded-xl border text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-1 ${
                  emblemsConfig.emojiSize === 'default'
                    ? 'bg-amber-100 border-amber-500 text-black font-black shadow-sm ring-1 ring-amber-400'
                    : 'bg-slate-50 border-slate-200 text-black hover:bg-slate-100'
                }`}
              >
                <span className="text-xs font-bold">افتراضي (Default)</span>
                <span className="text-[10px] text-slate-600 font-mono">32x32 بكسل</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (onUpdateEmojiSize) onUpdateEmojiSize('large');
                  showToast('تم ضبط حجم الفيسات داخل الرسائل إلى كبير (44px) 📏', 'info');
                }}
                className={`p-2.5 rounded-xl border text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-1 ${
                  emblemsConfig.emojiSize === 'large'
                    ? 'bg-amber-100 border-amber-500 text-black font-black shadow-sm ring-1 ring-amber-400'
                    : 'bg-slate-50 border-slate-200 text-black hover:bg-slate-100'
                }`}
              >
                <span className="text-xs font-bold">كبير (Large)</span>
                <span className="text-[10px] text-slate-600 font-mono">44x44 بكسل</span>
              </button>
            </div>
          </div>

          {(() => {
            let maxNum = 0;
            emblemsConfig.items.forEach((item) => {
              if (item.type === 'emoji' && item.shortcut) {
                const match = item.shortcut.match(/^ف(\d+)$/);
                if (match) {
                  const n = parseInt(match[1], 10);
                  if (!isNaN(n) && n > maxNum) maxNum = n;
                }
              }
            });
            const nextShortcut = `ف${maxNum + 1}`;

            return (
              <div className="p-3.5 bg-white border border-slate-200 rounded-xl space-y-3 shadow-xs">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-black flex items-center gap-1.5 text-xs">
                    <PlusCircle className="w-4 h-4 text-purple-700" />
                    <span>إضافة فيس مخصص جديد (Custom Emoji)</span>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-900 font-mono text-xs font-black border border-purple-300 animate-pulse">
                    الكود التلقائي القادم: {nextShortcut}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      اسم / وصف الفيس:
                    </label>
                    <input
                      type="text"
                      placeholder={`مثال: فيس ${nextShortcut} السعيد`}
                      value={emojiTitleInput}
                      onChange={(e) => setEmojiTitleInput(e.target.value)}
                      className="w-full p-2 rounded-xl bg-white border border-slate-300 text-xs text-black outline-none focus:border-purple-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      رابط صورة الفيس أو الرفع من الجهاز (PNG / GIF — فردي أو متعدد):
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        placeholder="رابط الصورة أو GIF..."
                        value={emojiUrlInput}
                        onChange={(e) => setEmojiUrlInput(e.target.value)}
                        className="flex-1 min-w-[160px] p-2 rounded-xl bg-white border border-slate-300 text-xs text-black outline-none focus:border-purple-500 font-mono"
                      />
                      <label className="px-3 py-2 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-xl text-xs font-bold text-purple-800 flex items-center gap-1.5 cursor-pointer shrink-0">
                        <Download className="w-3.5 h-3.5" />
                        <span>{singleEmblemUploading === 'emoji' ? 'جارٍ الرفع...' : 'رفع 📁'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          disabled={Boolean(batchEmblemUpload) || singleEmblemUploading === 'emoji'}
                          className="hidden"
                          onChange={(e) => {
                            const files = Array.from(e.target.files || []);
                            e.target.value = '';
                            if (files.length === 0) return;
                            if (files.length === 1) {
                              const file = files[0];
                              handleSingleEmblemUpload('emoji', file, 'الفيس', (url, res) => {
                                setEmojiUrlInput(url);
                                if (!emojiTitleInput) {
                                  setEmojiTitleInput(file.name.replace(/\.[^/.]+$/, ''));
                                }
                                const notice = formatUploadDestinationNotice(res, 'الفيس');
                                showToast(notice.text, notice.type);
                              });
                            } else {
                              handleBatchEmblemFiles('emoji', files, {
                                titlePrefix: emojiTitleInput
                              });
                            }
                          }}
                        />
                      </label>
                      {singleEmblemUploading === 'emoji' && (
                        <button
                          type="button"
                          onClick={handleAbortSingleEmblem}
                          className="px-2.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black cursor-pointer shrink-0 transition-colors"
                        >
                          إلغاء الرفع
                        </button>
                      )}
                      <label className="px-3 py-2 bg-purple-100 hover:bg-purple-200 border border-purple-400 rounded-xl text-xs font-black text-purple-950 flex items-center gap-1.5 cursor-pointer shrink-0">
                        <Download className="w-3.5 h-3.5" />
                        <span>
                          {batchEmblemUpload?.type === 'emoji'
                            ? `جاري الرفع (${batchEmblemUpload.current}/${batchEmblemUpload.total})...`
                            : 'رفع عدة فيسات دفعة واحدة ✨'}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          disabled={Boolean(batchEmblemUpload)}
                          className="hidden"
                          onChange={(e) => {
                            const files = Array.from(e.target.files || []);
                            e.target.value = '';
                            if (files.length > 0) {
                              handleBatchEmblemFiles('emoji', files, {
                                titlePrefix: emojiTitleInput
                              });
                            }
                          }}
                        />
                      </label>
                    </div>
                  </div>
                </div>

                {batchEmblemUpload?.type === 'emoji' && (
                  <div className="p-2.5 rounded-xl bg-purple-50 border border-purple-300 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-purple-900">
                      <span>جاري رفع وإضافة الفيسات وترقيمها تلقائياً من ({nextShortcut}) ({batchEmblemUpload.current} / {batchEmblemUpload.total})...</span>
                      <button
                        type="button"
                        onClick={handleAbortBatchEmblems}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-black cursor-pointer shrink-0 transition-colors"
                      >
                        إلغاء الرفع
                      </button>
                    </div>
                    <div className="w-full h-2 rounded-full bg-purple-200 overflow-hidden">
                      <div
                        className="h-full bg-purple-600 transition-[width] duration-200"
                        style={{
                          width: `${Math.round((batchEmblemUpload.current / batchEmblemUpload.total) * 100)}%`
                        }}
                      />
                    </div>
                  </div>
                )}

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      if (!emojiUrlInput.trim()) {
                        showToast('يرجى إدخال رابط الفيس أو رفع صورة أولاً', 'error');
                        return;
                      }
                      if (onAddEmblem) {
                        onAddEmblem({
                          type: 'emoji',
                          title: emojiTitleInput.trim() || `فيس ${nextShortcut}`,
                          imageUrl: emojiUrlInput.trim()
                        });
                        setEmojiTitleInput('');
                        setEmojiUrlInput('');
                        showToast(`تم حفظ الفيس بنجاح بالكود التسلسلي (${nextShortcut}) ⚡`, 'success');
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-md"
                  >
                    <PlusCircle className="w-4 h-4" />
                    <span>تأكيد الإضافة بالكود التلقائي ({nextShortcut}) 💾</span>
                  </button>
                </div>
              </div>
            );
          })()}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="font-bold text-black text-xs">
                مكتبة الفيسات المخصصة ({emblemsConfig.items.filter((i) => i.type === 'emoji').length}):
              </div>
              <input
                type="text"
                placeholder="بحث بالكود (مثل ف1) أو الاسم..."
                value={emojiSearchQuery}
                onChange={(e) => setEmojiSearchQuery(e.target.value)}
                className="p-1.5 rounded-lg bg-white border border-slate-300 text-xs text-black outline-none w-48 font-mono"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
              {emblemsConfig.items
                .filter((item) => item.type === 'emoji')
                .filter((item) => {
                  if (!emojiSearchQuery) return true;
                  const q = emojiSearchQuery.toLowerCase();
                  return (
                    (item.shortcut && item.shortcut.toLowerCase().includes(q)) ||
                    item.title.toLowerCase().includes(q)
                  );
                })
                .sort((a, b) => (a.codeNumber || 0) - (b.codeNumber || 0))
                .map((emoji) => (
                  <div
                    key={emoji.id}
                    className="p-2.5 bg-white border border-slate-200 hover:border-purple-400 rounded-xl flex flex-col items-center justify-between gap-1.5 text-center transition-colors group shadow-xs"
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-xs font-mono font-black border border-amber-300">
                        {emoji.shortcut}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (emoji.shortcut) {
                            navigator.clipboard.writeText(emoji.shortcut)
                              .then(() => showToast(`تم نسخ الكود [${emoji.shortcut}] للحافظة! الصقه بالمحادثة ⚡`, 'info'))
                              .catch(() => showToast('تعذر النسخ التلقائي', 'error'));
                          }
                        }}
                        className="p-1 hover:bg-slate-100 text-slate-600 hover:text-amber-800 rounded cursor-pointer"
                        title="نسخ الكود"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="w-12 h-12 flex items-center justify-center p-1 bg-slate-100 border border-slate-200 rounded-lg">
                      {emoji.imageUrl?.trim() && (
                        <img
                          src={optimizeCloudinaryImageUrl(emoji.imageUrl.trim(), { maxWidth: 44, quality: 'low' }) || emoji.imageUrl.trim()}
                          alt={emoji.shortcut || emoji.title}
                          className="w-10 h-10 object-contain hover:scale-125 transition-transform"
                          loading="lazy"
                          decoding="async"
                        />
                      )}
                    </div>

                    <div className="font-bold text-black text-[11px] truncate max-w-full">
                      {emoji.title}
                    </div>

                    <div className="pt-1 border-t border-slate-200 w-full flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => {
                          if (emoji.shortcut) {
                            onAdminAction('broadcastMessage', undefined, `تجربة الفيس: ${emoji.shortcut}`);
                            showToast(`تمت تجربة الفيس [${emoji.shortcut}] بالشات 💬`, 'success');
                          }
                        }}
                        className="text-[9px] text-purple-800 font-bold hover:underline cursor-pointer"
                      >
                        تجربة بالشات
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (onDeleteEmblem) onDeleteEmblem(emoji.id);
                        }}
                        className="text-slate-500 hover:text-rose-700 p-0.5 cursor-pointer"
                        title="حذف هذا الفيس"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
