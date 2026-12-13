/** Longest side of a stored article photo, in pixels. */
export const ARTICLE_IMAGE_SIZE = 512;

/**
 * Scales a photo down in the browser and returns it as a JPEG data URL, so
 * a phone picture of several megabytes is stored with a few dozen kilobytes.
 */
export async function downscaleImage(
  file: File,
  size = ARTICLE_IMAGE_SIZE,
): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not supported");
  // JPEG has no transparency: use a white background
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}
