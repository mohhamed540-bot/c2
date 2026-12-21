import type { ThemeFullStyle } from '../constants/themeStyles';
import type { PrivateMessage } from '../types/chat';

export interface PmBubbleClassOptions {
  bubbleStyle: string;
  isMe: boolean;
  isNightMode: boolean;
  isLightSurface: boolean;
  curTheme?: ThemeFullStyle;
}

export interface PmDeliveryMeta {
  kind: 'queued' | 'sending' | 'read' | 'delivered' | 'sent';
  label: string;
  title: string;
  icon: 'clock' | 'check' | 'double-check';
}

export function resolvePmRowDirectionClasses(_isMe: boolean): {
  rowAlignmentClass: string;
  bubbleColumnAlignmentClass: string;
  tailSide: 'right';
} {
  // Unified same-direction RTL layout: both outgoing and incoming PM messages
  // flow consistently from the right margin across the full width of the window.
  return {
    rowAlignmentClass: 'justify-start',
    bubbleColumnAlignmentClass: 'items-stretch',
    tailSide: 'right',
  };
}

export function resolvePmBubbleContainerClasses({
  bubbleStyle,
  isMe,
  isNightMode,
  isLightSurface,
  curTheme,
}: PmBubbleClassOptions): string {
  const meLightBubbleColors = curTheme
    ? `${curTheme.subHeaderBg || 'bg-amber-50'} ${curTheme.subHeaderText || 'text-slate-900'} border ${curTheme.subHeaderBorder || 'border-amber-200/90'} border-r-2 border-r-amber-500/80`
    : 'bg-amber-50 text-slate-900 border border-amber-200/90 border-r-2 border-r-amber-500/80';
  const otherLightBubbleColors = curTheme
    ? `${curTheme.cardBg || 'bg-white'} text-slate-900 border ${curTheme.cardBorder || 'border-slate-200/90'} border-r-2 border-r-indigo-400/75`
    : 'bg-white text-slate-900 border border-slate-200/90 border-r-2 border-r-indigo-400/75';

  switch (bubbleStyle) {
    case 'transparent':
      return isMe
        ? isLightSurface
          ? 'bg-transparent border-b border-amber-500/50 text-slate-900 shadow-none px-1 py-0.5'
          : 'bg-transparent border-b border-amber-500/45 text-amber-100 shadow-none px-1 py-0.5'
        : isLightSurface
        ? 'bg-transparent border-b border-slate-300/80 text-slate-900 shadow-none px-1 py-0.5'
        : 'bg-transparent border-b border-slate-700/70 text-slate-100 shadow-none px-1 py-0.5';

    case 'pill':
      return isMe
        ? isNightMode
          ? 'rounded-xl px-2.5 py-1 bg-[#251b12] text-amber-100 border border-amber-600/45 shadow-2xs'
          : `rounded-xl px-2.5 py-1 shadow-2xs ${meLightBubbleColors}`
        : isNightMode
        ? 'rounded-xl px-2.5 py-1 bg-[#162035] text-slate-100 border border-slate-700/80 shadow-2xs'
        : `rounded-xl px-2.5 py-1 shadow-2xs ${otherLightBubbleColors}`;

    case 'classic':
    case 'vintage':
      return isMe
        ? isNightMode
          ? 'rounded-md border border-amber-500/65 border-r-2 border-r-amber-400 bg-[#251b12] text-amber-100 shadow-2xs font-medium'
          : `rounded-md border shadow-2xs font-medium ${meLightBubbleColors}`
        : isNightMode
        ? 'rounded-md border border-slate-700 border-r-2 border-r-sky-400/70 bg-[#162035] text-slate-100 shadow-2xs font-medium'
        : `rounded-md border shadow-2xs font-medium ${otherLightBubbleColors}`;

    case 'glass':
      return isMe
        ? isNightMode
          ? 'rounded-xl rounded-tr-xs bg-amber-950/75 border border-amber-500/45 text-amber-100 shadow-xs'
          : 'rounded-xl rounded-tr-xs bg-white/92 border border-amber-300/80 border-r-2 border-r-amber-500 text-slate-900 shadow-2xs'
        : isNightMode
        ? 'rounded-xl rounded-tr-xs bg-slate-900/88 border border-slate-700/65 text-slate-100 shadow-xs'
        : 'rounded-xl rounded-tr-xs bg-white/90 border border-slate-200/85 text-slate-900 shadow-2xs';

    case 'sharp':
      return isMe
        ? isNightMode
          ? 'rounded-tl-xl rounded-br-xl rounded-tr-xs rounded-bl-xs border-r-3 border-amber-500 bg-[#251b12] text-amber-100 shadow-2xs'
          : `rounded-tl-xl rounded-br-xl rounded-tr-xs rounded-bl-xs border-r-3 shadow-2xs ${meLightBubbleColors}`
        : isNightMode
        ? 'rounded-tl-xl rounded-br-xl rounded-tr-xs rounded-bl-xs border-r-3 border-sky-400/80 bg-[#162035] text-slate-100 shadow-2xs'
        : `rounded-tl-xl rounded-br-xl rounded-tr-xs rounded-bl-xs border-r-3 shadow-2xs ${otherLightBubbleColors}`;

    case 'speech':
      return isMe
        ? isNightMode
          ? 'rounded-xl rounded-tr-xs bg-[#251b12] text-amber-100 border border-amber-600/45 shadow-2xs'
          : `rounded-xl rounded-tr-xs shadow-2xs ${meLightBubbleColors}`
        : isNightMode
        ? 'rounded-xl rounded-tr-xs bg-[#162035] text-slate-100 border border-slate-700/80 shadow-2xs'
        : `rounded-xl rounded-tr-xs shadow-2xs ${otherLightBubbleColors}`;

    case 'neon':
      return isMe
        ? 'rounded-xl rounded-tr-xs shadow-2xs shadow-amber-500/20 border border-amber-500/85 bg-[#251b12] text-amber-100'
        : 'rounded-xl rounded-tr-xs shadow-2xs shadow-indigo-500/20 border border-indigo-400/75 bg-[#162035] text-slate-100';

    case 'compact':
      return isMe
        ? isNightMode
          ? 'rounded-lg px-2 py-0.5 text-xs border border-amber-600/45 bg-[#251b12] text-amber-100'
          : `rounded-lg px-2 py-0.5 text-xs ${meLightBubbleColors}`
        : isNightMode
        ? 'rounded-lg px-2 py-0.5 text-xs border border-slate-700 bg-[#162035] text-slate-100'
        : `rounded-lg px-2 py-0.5 text-xs ${otherLightBubbleColors}`;

    case 'royal-gold':
      return isMe
        ? 'rounded-xl rounded-tr-xs border border-amber-400/90 bg-gradient-to-r from-amber-950/95 via-[#2c1f0c] to-yellow-950/85 text-amber-100 font-medium shadow-xs'
        : 'rounded-xl rounded-tr-xs border border-amber-500/40 bg-gradient-to-r from-slate-900 via-[#1d1812] to-slate-900 text-slate-100 shadow-xs';

    default:
      return isMe
        ? isNightMode
          ? 'bg-[#261b12] text-amber-100 rounded-xl rounded-tr-xs border border-amber-800/55 border-r-2 border-r-amber-500/80 shadow-2xs'
          : `rounded-xl rounded-tr-xs shadow-2xs ${meLightBubbleColors}`
        : isNightMode
        ? 'bg-[#172236] border border-slate-700/80 border-r-2 border-r-sky-500/65 text-slate-100 rounded-xl rounded-tr-xs shadow-2xs'
        : `rounded-xl rounded-tr-xs shadow-2xs ${otherLightBubbleColors}`;
  }
}

export function getPmDeliveryMeta(
  pm: Pick<PrivateMessage, 'deliveryState' | 'status'>
): PmDeliveryMeta {
  if (pm.deliveryState === 'queued') {
    return {
      kind: 'queued',
      label: 'بانتظار الشبكة',
      title: 'بانتظار استقرار الشبكة لإرسال الرسالة',
      icon: 'clock',
    };
  }
  if (pm.deliveryState === 'sending') {
    return {
      kind: 'sending',
      label: 'جاري الإرسال',
      title: 'جاري إرسال الرسالة...',
      icon: 'clock',
    };
  }
  if (pm.status === 'read') {
    return {
      kind: 'read',
      label: 'مقروءة',
      title: 'تمت قراءة الرسالة',
      icon: 'double-check',
    };
  }
  if (pm.status === 'delivered') {
    return {
      kind: 'delivered',
      label: 'مستلمة',
      title: 'تم استلام الرسالة',
      icon: 'double-check',
    };
  }
  return {
    kind: 'sent',
    label: 'أُرسلت',
    title: 'تم إرسال الرسالة',
    icon: 'check',
  };
}
