// School website photo gallery limits + client-side auto resize.
export const MAX_GALLERY_PHOTOS = 10;
export const MAX_GALLERY_FILE_MB = 3;
const MAX_DIMENSION = 1400;
const TARGET_BYTES = 400 * 1024;

export const GALLERY_HINT = `JPG/PNG/WEBP · up to ${MAX_GALLERY_FILE_MB} MB · auto resized to fit`;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read this image.'));
    };
    img.src = url;
  });
}

function toBlob(canvas, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
}

/** Downscale + compress so every gallery photo fits the grid. */
export async function resizeGalleryImage(file) {
  if (!file) throw new Error('No file selected.');
  if (!file.type.startsWith('image/')) throw new Error('Select a JPG, PNG or WEBP image.');
  if (file.size > MAX_GALLERY_FILE_MB * 1024 * 1024) {
    throw new Error(`Image is too large. Max ${MAX_GALLERY_FILE_MB} MB.`);
  }

  const img = await loadImage(file);
  const scale = Math.min(1, MAX_DIMENSION / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  let quality = 0.86;
  let blob = await toBlob(canvas, quality);
  while (blob && blob.size > TARGET_BYTES && quality > 0.5) {
    quality -= 0.12;
    blob = await toBlob(canvas, quality);
  }
  if (!blob) throw new Error('Could not process this image.');
  return new File([blob], 'gallery.webp', { type: 'image/webp' });
}

export function galleryPhotosOf(website) {
  return Array.isArray(website?.photos) ? website.photos.filter((p) => p && p.url) : [];
}
