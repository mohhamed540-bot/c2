import React, { useState } from 'react';
import { Play, Video } from 'lucide-react';

interface WallVideoPreviewProps {
  poster?: string;
  authorUsername: string;
  onOpenViewer: () => void;
  onStartFloating: () => void;
}

export const WallVideoPreview: React.FC<WallVideoPreviewProps> = ({
  poster,
  authorUsername,
  onOpenViewer,
  onStartFloating
}) => {
  const [posterFailed, setPosterFailed] = useState(false);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpenViewer}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpenViewer();
        }
      }}
      aria-label={`تشغيل فيديو @${authorUsername}`}
      className="relative group cursor-pointer overflow-hidden h-40 sm:h-44 w-full flex items-center justify-center bg-slate-950 select-none"
      title={`فيديو @${authorUsername} — اضغط للتشغيل أو التكبير`}
    >
      {poster && !posterFailed ? (
        <img
          src={poster}
          alt={`غلاف فيديو @${authorUsername}`}
          loading="lazy"
          decoding="async"
          onError={() => setPosterFailed(true)}
          className="h-40 sm:h-44 w-full object-cover opacity-90 group-hover:opacity-100 group-hover:scale-[1.02] transition-[transform,opacity]"
        />
      ) : (
        <div className="h-40 sm:h-44 w-full flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900 text-slate-300">
          <Video className="w-8 h-8 text-amber-400/80" />
          <span className="text-[11px] font-bold">معاينة فيديو خفيفة</span>
        </div>
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-black/35 pointer-events-none" />
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div className="w-12 h-12 rounded-full bg-black/70 border-2 border-amber-400/90 text-amber-300 flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
          <Play className="w-5 h-5 fill-amber-300 translate-x-[-1px]" />
        </div>
      </div>
      <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onStartFloating();
          }}
          className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-black cursor-pointer shadow"
        >
          تشغيل عائم ▶
        </button>
      </div>
      <div className="absolute top-1.5 right-1.5 bg-black/80 text-amber-300 font-bold text-[9.5px] px-1.5 py-0.5 rounded flex items-center gap-1 border border-amber-500/40 pointer-events-none">
        <Video className="w-2.5 h-2.5 text-amber-400" />
        <span>اضغط للتشغيل</span>
      </div>
    </div>
  );
};

