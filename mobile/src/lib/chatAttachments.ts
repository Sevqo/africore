export interface PreparedAttachment {
  name: string;
  mime: string;
  size_bytes: number;
  data_url: string;
}

const MAX_DATA_URL_LEN = 880_000;
const MAX_NON_IMAGE_BYTES = 650_000;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result) {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read selected file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read selected file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode selected image.'));
    img.src = src;
  });
}

function estimateBase64Bytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma === -1) return dataUrl.length;
  return Math.round(((dataUrl.length - comma - 1) * 3) / 4);
}

/**
 * Prepares a file for Team Chat attachment.
 * Automatically resizes & compresses large phone photos in-browser so iPhone/Android
 * camera images attach smoothly without hitting payload limits.
 */
export async function prepareChatAttachment(file: File): Promise<PreparedAttachment> {
  const mime = file.type || 'application/octet-stream';

  if (!mime.startsWith('image/')) {
    if (file.size > MAX_NON_IMAGE_BYTES) {
      throw new Error('Documents must be 650 KB or smaller.');
    }
    const dataUrl = await readFileAsDataUrl(file);
    if (dataUrl.length > MAX_DATA_URL_LEN) {
      throw new Error('Documents must be 650 KB or smaller.');
    }
    return {
      name: file.name,
      mime,
      size_bytes: file.size,
      data_url: dataUrl,
    };
  }

  // Small images can be uploaded directly without re-encoding
  if (file.size <= 380_000) {
    const directUrl = await readFileAsDataUrl(file);
    if (directUrl.length <= MAX_DATA_URL_LEN) {
      return {
        name: file.name,
        mime,
        size_bytes: file.size,
        data_url: directUrl,
      };
    }
  }

  // Auto-compress larger mobile/desktop photos using an offscreen canvas
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const maxDims = [1440, 1120, 860, 640];
    const qualities = [0.82, 0.7, 0.56, 0.44];

    for (const maxDim of maxDims) {
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      for (const quality of qualities) {
        const compressed = canvas.toDataURL('image/jpeg', quality);
        if (compressed.length <= MAX_DATA_URL_LEN) {
          const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
          return {
            name: `${baseName}.jpg`,
            mime: 'image/jpeg',
            size_bytes: estimateBase64Bytes(compressed),
            data_url: compressed,
          };
        }
      }
    }
    throw new Error('Could not compress image small enough to attach. Try a smaller photo.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
