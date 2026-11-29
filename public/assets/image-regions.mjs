// Translate model-provided normalized boxes into bounded source-image pixels.
export function logoRegion(icon, dimensions) {
  if (!icon || !Number.isInteger(icon.imageIndex) || icon.imageIndex < 0 ||
      icon.imageIndex >= dimensions.length) return null;
  const { x, y, width, height } = icon;
  if (![x, y, width, height].every(Number.isInteger) || x < 0 || y < 0 ||
      width <= 0 || height <= 0 || x + width > 1000 || y + height > 1000) return null;
  const image = dimensions[icon.imageIndex];
  if (!image || image.width <= 0 || image.height <= 0) return null;
  const left = Math.floor(x * image.width / 1000);
  const top = Math.floor(y * image.height / 1000);
  const right = Math.ceil((x + width) * image.width / 1000);
  const bottom = Math.ceil((y + height) * image.height / 1000);
  return { imageIndex: icon.imageIndex, x: left, y: top, width: right - left, height: bottom - top };
}
