import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('canonical avatar, banner, and gift badge URL widths stay identical across all chat screens at default scale', async () => {
  const {
    CANONICAL_AVATAR_MAX_WIDTH,
    CANONICAL_BANNER_MAX_WIDTH,
    CANONICAL_GIFT_BADGE_MAX_WIDTH,
    resolveCanonicalAvatarMaxWidth,
    resolveCanonicalBannerMaxWidth,
    optimizeCloudinaryImageUrl
  } = await import('../src/utils/mediaUrl');

  assert.equal(resolveCanonicalAvatarMaxWidth(undefined), CANONICAL_AVATAR_MAX_WIDTH);
  assert.equal(resolveCanonicalAvatarMaxWidth(100), CANONICAL_AVATAR_MAX_WIDTH);
  assert.equal(resolveCanonicalAvatarMaxWidth(80), CANONICAL_AVATAR_MAX_WIDTH);
  assert.ok(resolveCanonicalAvatarMaxWidth(150) > CANONICAL_AVATAR_MAX_WIDTH);

  assert.equal(resolveCanonicalBannerMaxWidth(undefined), CANONICAL_BANNER_MAX_WIDTH);
  assert.equal(resolveCanonicalBannerMaxWidth(100), CANONICAL_BANNER_MAX_WIDTH);
  assert.equal(resolveCanonicalBannerMaxWidth(75), CANONICAL_BANNER_MAX_WIDTH);
  assert.ok(resolveCanonicalBannerMaxWidth(150) > CANONICAL_BANNER_MAX_WIDTH);

  assert.equal(CANONICAL_GIFT_BADGE_MAX_WIDTH, 36);

  const sampleAvatar = 'https://res.cloudinary.com/demo/image/upload/v1700000001/avatars/user.jpg';
  const roomAvatar = optimizeCloudinaryImageUrl(sampleAvatar, {
    isAvatar: true,
    maxWidth: resolveCanonicalAvatarMaxWidth(100),
    quality: 'low'
  });
  const pmAvatar = optimizeCloudinaryImageUrl(sampleAvatar, {
    isAvatar: true,
    maxWidth: CANONICAL_AVATAR_MAX_WIDTH
  });
  assert.equal(roomAvatar, pmAvatar, 'Room, Roster, Wall, and PM must request identical avatar cache URLs');
});

test('components share canonical Cloudinary width helpers and WallVideoPreview does not auto-play video', () => {
  const root = process.cwd();

  const avatarSrc = fs.readFileSync(path.join(root, 'src/components/AvatarWithFrame.tsx'), 'utf8');
  assert.match(avatarSrc, /CANONICAL_AVATAR_MAX_WIDTH/);
  assert.doesNotMatch(avatarSrc, /maxWidth:\s*isLargeProfile\s*\?\s*96\s*:\s*52/);

  const rosterSrc = fs.readFileSync(path.join(root, 'src/components/MembersRosterDrawer.tsx'), 'utf8');
  assert.match(rosterSrc, /CANONICAL_BANNER_MAX_WIDTH/);
  assert.match(rosterSrc, /CANONICAL_GIFT_BADGE_MAX_WIDTH/);
  assert.doesNotMatch(rosterSrc, /maxWidth:\s*40/);

  const pmDrawerSrc = fs.readFileSync(path.join(root, 'src/components/PrivateChatDrawerPanel.tsx'), 'utf8');
  assert.match(pmDrawerSrc, /CANONICAL_BANNER_MAX_WIDTH/);
  assert.doesNotMatch(pmDrawerSrc, /optimizeCloudinaryImageUrl\(banner,\s*\{\s*maxWidth:\s*80/);

  const wallSrc = fs.readFileSync(path.join(root, 'src/components/WallDrawerPanel.tsx'), 'utf8');
  assert.match(wallSrc, /resolveCanonicalAvatarMaxWidth/);
  assert.match(wallSrc, /resolveCanonicalBannerMaxWidth/);
  assert.doesNotMatch(wallSrc, /maxWidth:\s*48/);

  const roomRowSrc = fs.readFileSync(path.join(root, 'src/components/ChatRoomMessageRow.tsx'), 'utf8');
  assert.match(roomRowSrc, /resolveCanonicalAvatarMaxWidth/);
  assert.match(roomRowSrc, /resolveCanonicalBannerMaxWidth/);
  assert.doesNotMatch(roomRowSrc, /optimizeCloudinaryImageUrl\(replyBannerUrl,\s*\{\s*maxWidth:\s*120/);

  const pmRowSrc = fs.readFileSync(path.join(root, 'src/components/PrivateMessageRow.tsx'), 'utf8');
  assert.match(pmRowSrc, /resolveCanonicalAvatarMaxWidth/);
  assert.match(pmRowSrc, /resolveCanonicalBannerMaxWidth/);

  const micSlotsSrc = fs.readFileSync(path.join(root, 'src/components/MicSlotsBar.tsx'), 'utf8');
  assert.match(micSlotsSrc, /CANONICAL_AVATAR_MAX_WIDTH/);
  assert.match(micSlotsSrc, /CANONICAL_BANNER_MAX_WIDTH/);
  assert.match(micSlotsSrc, /CANONICAL_GIFT_BADGE_MAX_WIDTH/);
  assert.doesNotMatch(micSlotsSrc, /maxWidth:\s*(?:32|80)\b/);

  const revealSrc = fs.readFileSync(path.join(root, 'src/components/AudioAlertsAndRevealModals.tsx'), 'utf8');
  assert.match(revealSrc, /CANONICAL_AVATAR_MAX_WIDTH/);
  assert.doesNotMatch(revealSrc, /maxWidth:\s*48\b/);

  const roomModalsSrc = fs.readFileSync(path.join(root, 'src/components/RoomAndMemberModals.tsx'), 'utf8');
  assert.match(roomModalsSrc, /CANONICAL_BANNER_MAX_WIDTH/);
  assert.doesNotMatch(roomModalsSrc, /maxWidth:\s*180\b/);

  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.match(appSrc, /CANONICAL_BANNER_MAX_WIDTH/);
  assert.doesNotMatch(appSrc, /optimizeCloudinaryImageUrl\(banner,\s*\{\s*maxWidth:\s*120/);

  const wallVideoSrc = fs.readFileSync(path.join(root, 'src/components/WallVideoPreview.tsx'), 'utf8');
  assert.doesNotMatch(wallVideoSrc, /<video[\s>]/, 'WallVideoPreview must not mount <video> before click');
  assert.doesNotMatch(wallVideoSrc, /\.play\(/, 'WallVideoPreview must not auto-play video on scroll');
  assert.doesNotMatch(wallVideoSrc, /transition-all/, 'WallVideoPreview must avoid transition-all');
  assert.doesNotMatch(wallVideoSrc, /batterySaver|onMediaError/, 'WallVideoPreview must drop unused props');
  assert.match(wallVideoSrc, /transition-\[transform,opacity\]/);
  assert.match(wallVideoSrc, /loading="lazy"/);
  assert.match(wallVideoSrc, /onOpenViewer/);
});
