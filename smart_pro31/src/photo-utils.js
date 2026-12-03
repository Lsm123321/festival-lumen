export const MAX_PHOTOS = 12;
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export function validatePhoto(file) {
  if (!file || !IMAGE_TYPES.includes(file.type)) return '请选择 JPG、PNG、WebP 或 GIF 图片';
  if (!Number.isFinite(file.size) || file.size <= 0) return '图片为空或无法读取';
  if (file.size > MAX_FILE_BYTES) return '每张图片不能超过 8 MB';
  return null;
}

export function fitImage(width, height, maxSide = 1024) {
  if (!(width > 0 && height > 0 && maxSide > 0)) throw new RangeError('Invalid image dimensions');
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
