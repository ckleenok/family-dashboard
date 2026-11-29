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

export function accountRowRegion(row, icon, dimensions) {
  const rowBox = logoRegion(row, dimensions);
  const iconBox = logoRegion(icon, dimensions);
  const base = rowBox ?? iconBox;
  if (!base) return null;
  const boxes = [rowBox, iconBox].filter(box => box?.imageIndex === base.imageIndex);
  const top = Math.min(...boxes.map(box => box.y));
  const bottom = Math.max(...boxes.map(box => box.y + box.height));
  const padding = Math.max(12, Math.ceil((bottom - top) * 0.4));
  const image = dimensions[base.imageIndex];
  const y = Math.max(0, top - padding);
  return { imageIndex: base.imageIndex, x: 0, y, width: image.width,
    height: Math.min(image.height, bottom + padding) - y };
}
