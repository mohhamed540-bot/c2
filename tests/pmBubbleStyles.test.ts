import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getPmDeliveryMeta,
  resolvePmBubbleContainerClasses,
  resolvePmRowDirectionClasses,
} from '../src/utils/pmBubbleStyles.ts';

test('resolvePmRowDirectionClasses aligns both outgoing and incoming PM messages in the same full-width RTL direction', () => {
  const me = resolvePmRowDirectionClasses(true);
  assert.equal(me.rowAlignmentClass, 'justify-start');
  assert.equal(me.bubbleColumnAlignmentClass, 'items-stretch');
  assert.equal(me.tailSide, 'right');

  const other = resolvePmRowDirectionClasses(false);
  assert.equal(other.rowAlignmentClass, 'justify-start');
  assert.equal(other.bubbleColumnAlignmentClass, 'items-stretch');
  assert.equal(other.tailSide, 'right');
});

test('resolvePmBubbleContainerClasses avoids rounded-full oval warping on pill style and keeps right-edge RTL consistency', () => {
  const presets = [
    'default',
    'transparent',
    'pill',
    'classic',
    'vintage',
    'glass',
    'sharp',
    'speech',
    'neon',
    'compact',
    'royal-gold',
  ];

  for (const bubbleStyle of presets) {
    for (const isMe of [true, false]) {
      for (const isNightMode of [true, false]) {
        const cls = resolvePmBubbleContainerClasses({
          bubbleStyle,
          isMe,
          isNightMode,
          isLightSurface: !isNightMode,
        });
        assert.ok(cls.trim().length > 0, `Expected classes for ${bubbleStyle}`);
        assert.equal(
          /\brounded-full\b/.test(cls),
          false,
          `Preset ${bubbleStyle} must not apply rounded-full to multi-row PM bubbles`
        );
      }
    }
  }

  const defaultMe = resolvePmBubbleContainerClasses({
    bubbleStyle: 'default',
    isMe: true,
    isNightMode: true,
    isLightSurface: false,
  });
  assert.match(defaultMe, /\brounded-tr-xs\b/);

  const defaultOther = resolvePmBubbleContainerClasses({
    bubbleStyle: 'default',
    isMe: false,
    isNightMode: true,
    isLightSurface: false,
  });
  assert.match(defaultOther, /\brounded-tr-xs\b/);
});

test('getPmDeliveryMeta maps delivery states and read receipts cleanly', () => {
  assert.equal(getPmDeliveryMeta({ deliveryState: 'queued', status: 'sent' }).kind, 'queued');
  assert.equal(getPmDeliveryMeta({ deliveryState: 'sending', status: 'sent' }).kind, 'sending');
  assert.equal(getPmDeliveryMeta({ status: 'read' }).kind, 'read');
  assert.equal(getPmDeliveryMeta({ status: 'delivered' }).kind, 'delivered');
  assert.equal(getPmDeliveryMeta({ status: 'sent' }).kind, 'sent');
  assert.equal(getPmDeliveryMeta({}).label, 'أُرسلت');
});
