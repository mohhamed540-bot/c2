import React, { useSyncExternalStore } from 'react';
import {
  getRelativeTimeServerSnapshot,
  getRelativeTimeTickSnapshot,
  subscribeRelativeTimeTick
} from '../utils/relativeTimeStore';

interface RelativeTimeLabelProps {
  msg: { id?: string; time?: string; timestamp?: number };
  formatTime: (msg: { id?: string; time?: string; timestamp?: number }) => string;
  fallbackLabel?: string;
  className?: string;
  title?: string;
}

export const RelativeTimeLabel: React.FC<RelativeTimeLabelProps> = React.memo(
  ({ msg, formatTime, fallbackLabel, className, title }) => {
    const tick = useSyncExternalStore(
      subscribeRelativeTimeTick,
      getRelativeTimeTickSnapshot,
      getRelativeTimeServerSnapshot
    );
    void tick;
    const label = formatTime ? formatTime(msg) : fallbackLabel || '';
    return (
      <span className={className} title={title}>
        {label}
      </span>
    );
  }
);

RelativeTimeLabel.displayName = 'RelativeTimeLabel';
