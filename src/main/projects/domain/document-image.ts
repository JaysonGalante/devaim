const IMAGE_FILE_NAME = /^(.*?)\.(png|jpe?g|gif|webp)$/i;
const UNSAFE_CHARACTERS = /[^\w.-]+/g;
const EDGE_PUNCTUATION = /^[.-]+|[.-]+$/g;
const DEFAULT_BASE_NAME = 'image';
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];
const GIF_SIGNATURE = [0x47, 0x49, 0x46, 0x38];
const RIFF_SIGNATURE = [0x52, 0x49, 0x46, 0x46];
const WEBP_SIGNATURE = [0x57, 0x45, 0x42, 0x50];
const WEBP_SIGNATURE_OFFSET = 8;

// The name under which devaim stores an image that the user adds to a document, or null when it is not an image name.
export function buildImageName(fileName: string): string | null {
  const match = (fileName.split(/[\\/]/).pop() ?? '').match(IMAGE_FILE_NAME);
  if (!match) return null;
  const [, baseName = '', extension = ''] = match;
  const safeBaseName = baseName.replace(UNSAFE_CHARACTERS, '-').replace(EDGE_PUNCTUATION, '') || DEFAULT_BASE_NAME;
  return `${safeBaseName}.${extension.toLowerCase()}`;
}

// The second image of the same name is image-2.png, so that neither replaces the other.
export function numberImageName(imageName: string, copyNumber: number): string {
  return copyNumber === 1 ? imageName : imageName.replace(/(\.[a-z]+)$/, `-${copyNumber}$1`);
}

export function isImageContent(bytes: Uint8Array): boolean {
  const startsWith = (signature: number[], offset = 0) => signature.every((byte, index) => bytes[offset + index] === byte);
  return (
    startsWith(PNG_SIGNATURE) ||
    startsWith(JPEG_SIGNATURE) ||
    startsWith(GIF_SIGNATURE) ||
    (startsWith(RIFF_SIGNATURE) && startsWith(WEBP_SIGNATURE, WEBP_SIGNATURE_OFFSET))
  );
}
