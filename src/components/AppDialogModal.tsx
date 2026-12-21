import React from 'react';
import { X } from 'lucide-react';

export interface AppDialogState {
  type: 'confirm' | 'prompt';
  title: string;
  message: string;
  placeholder?: string;
  defaultValue?: string;
  inputType?: string;
  onConfirm: (value: string) => void;
}

export interface AppDialogModalProps {
  appDialog: AppDialogState | null;
  appDialogInput: string;
  setAppDialogInput: React.Dispatch<React.SetStateAction<string>>;
  onClose: () => void;
}

export const AppDialogModal = React.memo<AppDialogModalProps>(
  ({ appDialog, appDialogInput, setAppDialogInput, onClose }) => {
    if (!appDialog) return null;

    const handleConfirm = () => {
      const val = appDialogInput;
      const cb = appDialog.onConfirm;
      onClose();
      cb(val);
    };

    return (
      <div
        className="fixed inset-0 z-[10060] bg-slate-950/75 flex items-center justify-center p-4"
        onClick={onClose}
      >
        <div
          className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden text-right"
          dir="rtl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
            <h4 className="font-black text-sm text-white">{appDialog.title}</h4>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-4 space-y-3">
            <p className="text-xs text-slate-200 whitespace-pre-line leading-relaxed">{appDialog.message}</p>
            {appDialog.type === 'prompt' && (
              <input
                type={appDialog.inputType || 'text'}
                value={appDialogInput}
                onChange={(e) => setAppDialogInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleConfirm();
                  }
                }}
                placeholder={appDialog.placeholder || ''}
                autoFocus
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white text-xs outline-none focus:border-amber-500"
              />
            )}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-black cursor-pointer"
              >
                تأكيد
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
);
AppDialogModal.displayName = 'AppDialogModal';
