import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('loadedImageCache tracks loaded URLs, unmarks errors, clears, and stays bounded at 600', async () => {
  const {
    isImageUrlLoaded,
    markImageUrlLoaded,
    unmarkImageUrlLoaded,
    clearLoadedImageCache
  } = await import('../src/utils/loadedImageCache');

  clearLoadedImageCache();
  assert.equal(isImageUrlLoaded('https://example.com/bg1.jpg'), false);
  assert.equal(isImageUrlLoaded(''), false);

  markImageUrlLoaded('  https://example.com/bg1.jpg  ');
  assert.equal(isImageUrlLoaded('https://example.com/bg1.jpg'), true);

  unmarkImageUrlLoaded('https://example.com/bg1.jpg');
  assert.equal(isImageUrlLoaded('https://example.com/bg1.jpg'), false);

  for (let i = 0; i < 650; i++) {
    markImageUrlLoaded(`https://example.com/item-${i}.png`);
  }
  assert.equal(isImageUrlLoaded('https://example.com/item-0.png'), false, 'Oldest entry should be evicted past 600');
  assert.equal(isImageUrlLoaded('https://example.com/item-649.png'), true, 'Newest entry must remain cached');

  clearLoadedImageCache();
  assert.equal(isImageUrlLoaded('https://example.com/item-649.png'), false);
});

test('Cloudinary preview, full image, video thumbnail, and banner URLs stay stable across sustained RTT swings', async () => {
  const {
    reportWebRtcNetworkHealth,
    reportSocketRttLatency,
    setServerChatQualitySettings,
    setUserLocalWeakNetOverride,
    QUALITY_PRESET_TEMPLATES
  } = await import('../src/utils/networkQualityEngine');
  const {
    getCloudinaryBlurredPreviewUrl,
    getCloudinaryFullImageUrl,
    getCloudinaryVideoThumbnailUrl,
    optimizeCloudinaryImageUrl
  } = await import('../src/utils/mediaUrl');

  setServerChatQualitySettings(QUALITY_PRESET_TEMPLATES.auto);
  setUserLocalWeakNetOverride('inherit');

  const gifUrl = 'https://res.cloudinary.com/demo/image/upload/v1700000001/chat/anim.gif';
  const imgUrl = 'https://res.cloudinary.com/demo/image/upload/v1700000001/chat/photo.jpg';
  const videoUrl = 'https://res.cloudinary.com/demo/video/upload/v1700000001/chat/clip.mp4';
  const bannerUrl = 'https://res.cloudinary.com/demo/image/upload/v1700000001/banners/name.png';

  const beforeGifPreview = getCloudinaryBlurredPreviewUrl(gifUrl);
  const beforeImgPreview = getCloudinaryBlurredPreviewUrl(imgUrl);
  const beforeFullImg = getCloudinaryFullImageUrl(imgUrl);
  const beforeFullGif = getCloudinaryFullImageUrl(gifUrl);
  const beforeVideoThumb = getCloudinaryVideoThumbnailUrl(videoUrl);
  const beforeBanner = optimizeCloudinaryImageUrl(bannerUrl, { maxWidth: 150, quality: 'low' });

  // Simulate severe transient network degradation
  reportWebRtcNetworkHealth({ packetLossPct: 12, rttMs: 680 });
  reportSocketRttLatency(750);
  reportSocketRttLatency(820);

  assert.equal(getCloudinaryBlurredPreviewUrl(gifUrl), beforeGifPreview, 'GIF preview URL must not churn on RTT swings');
  assert.equal(getCloudinaryBlurredPreviewUrl(imgUrl), beforeImgPreview, 'Image preview URL must not churn on RTT swings');
  assert.equal(getCloudinaryFullImageUrl(imgUrl), beforeFullImg, 'Full image URL must not churn on RTT swings');
  assert.equal(getCloudinaryFullImageUrl(gifUrl), beforeFullGif, 'Full GIF URL must not churn on RTT swings');
  assert.equal(getCloudinaryVideoThumbnailUrl(videoUrl), beforeVideoThumb, 'Video thumbnail URL must not churn on RTT swings');
  assert.equal(optimizeCloudinaryImageUrl(bannerUrl, { maxWidth: 150, quality: 'low' }), beforeBanner, 'Banner URL must not churn on RTT swings');
});

test('Navigation banner visibility and flash-prevention source contracts hold', () => {
  const root = process.cwd();

  const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.doesNotMatch(appSrc, /weakNetReadyKey/);
  assert.match(appSrc, /const \[bannersReady, setBannersReady\] = useState<boolean>\(\(\) => !isWeakNetwork\);/);
  assert.match(appSrc, /setBannersReady\(true\)/);

  const profileSrc = fs.readFileSync(path.join(root, 'src/components/MemberProfileDrawer.tsx'), 'utf8');
  assert.doesNotMatch(profileSrc, /profileCoverBg\s*=\s*!isWeakNetwork/);

  const rosterSrc = fs.readFileSync(path.join(root, 'src/components/MembersRosterDrawer.tsx'), 'utf8');
  assert.match(rosterSrc, /isImageUrlLoaded/);
  assert.match(rosterSrc, /markImageUrlLoaded/);
  assert.doesNotMatch(rosterSrc, /bg-white[\s\S]{0,120}effectiveBgUrl/);
  assert.doesNotMatch(rosterSrc, /duration-300/);

  const bannerCardSrc = fs.readFileSync(path.join(root, 'src/components/RoomBannerCard.tsx'), 'utf8');
  assert.match(bannerCardSrc, /decoding="sync"/);
  assert.match(bannerCardSrc, /markImageUrlLoaded/);

  const avatarSrc = fs.readFileSync(path.join(root, 'src/components/AvatarWithFrame.tsx'), 'utf8');
  assert.doesNotMatch(avatarSrc, /decoding="async"/);
  assert.match(avatarSrc, /eager = true/);

  const chatRowSrc = fs.readFileSync(path.join(root, 'src/components/ChatRoomMessageRow.tsx'), 'utf8');
  const chatRowMediaIdx = chatRowSrc.indexOf('loading="lazy"');
  assert.ok(chatRowMediaIdx > 0, 'Expected lazy media images in ChatRoomMessageRow');
  const chatRowBannerAndAvatarPart = chatRowSrc.slice(0, chatRowMediaIdx);
  assert.doesNotMatch(chatRowBannerAndAvatarPart, /decoding="async"/, 'Banners and avatars must stay decoding="sync"');
  assert.match(chatRowSrc.slice(chatRowMediaIdx), /decoding="async"/, 'Lazy message content media should decode asynchronously');
});
