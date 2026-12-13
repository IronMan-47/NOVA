import { CapabilityRegistry } from './capabilityRegistry';
import type { InferenceMessage, InferenceParams } from './types';

export const MAX_MESSAGES_PER_REQUEST = 100;
export const MAX_IMAGES_PER_MESSAGE = 4;
export const MAX_SINGLE_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB decoded
export const MAX_AGGREGATE_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB decoded across all messages
export const MAX_IMAGE_BASE64_LENGTH = Math.ceil((MAX_SINGLE_IMAGE_BYTES * 4) / 3) + 128;

const DATA_URI_IMAGE_PREFIX = /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i;
const ANY_DATA_URI_PREFIX = /^data:/i;

export type SupportedImageFormat = 'jpeg' | 'png' | 'webp' | 'gif';

/**
 * Strips any supported data:image/...;base64, prefix so providers like Ollama
 * receive raw base64 rather than a data URI.
 */
export function stripDataUriPrefix(img: string): string {
  if (typeof img !== 'string') return '';
  return img.trim().replace(DATA_URI_IMAGE_PREFIX, '');
}

export interface ImageValidationResult {
  valid: boolean;
  error?: string;
  totalImageBytes?: number;
  normalizedMessages?: InferenceMessage[];
}

/**
 * Detects the raster image format from decoded magic bytes.
 * Returns null if the bytes do not match JPEG, PNG, GIF, or WebP.
 */
export function detectImageFormat(bytes: Buffer): SupportedImageFormat | null {
  if (!bytes || bytes.length < 4) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }

  // GIF: GIF87a or GIF89a
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return 'gif';
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }

  return null;
}

/**
 * Checks whether decoded image bytes start with a supported raster image signature.
 */
export function hasValidImageSignature(bytes: Buffer): boolean {
  return detectImageFormat(bytes) !== null;
}

/**
 * Validates a single base64-encoded image string for strict format, MIME/signature match,
 * decoded byte size, and returns normalized raw base64.
 */
export function validateSingleImageBase64(img: unknown): {
  valid: boolean;
  normalizedBase64?: string;
  format?: SupportedImageFormat;
  byteLength?: number;
  error?: string;
} {
  if (typeof img !== 'string' || !img.trim()) {
    return { valid: false, error: 'Image payload must be a non-empty base64 string.' };
  }

  const trimmed = img.trim();
  let clean = trimmed;
  let declaredFormat: SupportedImageFormat | null = null;

  if (ANY_DATA_URI_PREFIX.test(trimmed)) {
    const match = trimmed.match(DATA_URI_IMAGE_PREFIX);
    if (!match) {
      return {
        valid: false,
        error: 'Malformed or unsupported image data URI. Expected data:image/(jpeg|png|webp|gif);base64,...',
      };
    }
    const rawMime = match[1].toLowerCase();
    declaredFormat = rawMime === 'jpg' ? 'jpeg' : (rawMime as SupportedImageFormat);
    clean = trimmed.slice(match[0].length);
  }

  if (!clean || clean.length > MAX_IMAGE_BASE64_LENGTH) {
    return {
      valid: false,
      error: `Image payload exceeds maximum allowed size of ${MAX_SINGLE_IMAGE_BYTES / (1024 * 1024)}MB.`,
    };
  }

  if (clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) {
    return { valid: false, error: 'Malformed base64 image data.' };
  }

  const decoded = Buffer.from(clean, 'base64');
  if (decoded.length === 0) {
    return { valid: false, error: 'Decoded image payload is empty.' };
  }
  if (decoded.length > MAX_SINGLE_IMAGE_BYTES) {
    return {
      valid: false,
      error: `Image payload exceeds ${MAX_SINGLE_IMAGE_BYTES / (1024 * 1024)}MB decoded limit.`,
    };
  }

  const detectedFormat = detectImageFormat(decoded);
  if (!detectedFormat) {
    return {
      valid: false,
      error: 'Invalid or unsupported image signature. Expected JPEG, PNG, WebP, or GIF.',
    };
  }

  if (declaredFormat && declaredFormat !== detectedFormat) {
    return {
      valid: false,
      error: `Image MIME type mismatch: declared "${declaredFormat}" but decoded bytes are "${detectedFormat}".`,
    };
  }

  return {
    valid: true,
    normalizedBase64: clean,
    format: detectedFormat,
    byteLength: decoded.length,
  };
}

/**
 * Validates message count, per-message image count, per-image size/signature,
 * and aggregate image size across all messages.
 */
export function validateInferenceMessagesAndImages(
  messages: InferenceMessage[]
): ImageValidationResult {
  if (!Array.isArray(messages)) {
    return { valid: false, error: 'Messages must be an array.' };
  }

  if (messages.length > MAX_MESSAGES_PER_REQUEST) {
    return {
      valid: false,
      error: `Message count (${messages.length}) exceeds maximum limit of ${MAX_MESSAGES_PER_REQUEST}.`,
    };
  }

  let aggregateBytes = 0;
  const normalizedMessages: InferenceMessage[] = [];

  for (const msg of messages) {
    if (!msg.images || msg.images.length === 0) {
      normalizedMessages.push({ ...msg });
      continue;
    }

    if (msg.images.length > MAX_IMAGES_PER_MESSAGE) {
      return {
        valid: false,
        error: `Too many images in single message (max ${MAX_IMAGES_PER_MESSAGE}).`,
      };
    }

    const normalizedImages: string[] = [];
    for (const img of msg.images) {
      const check = validateSingleImageBase64(img);
      if (!check.valid || !check.normalizedBase64) {
        return { valid: false, error: check.error };
      }
      aggregateBytes += check.byteLength || 0;
      if (aggregateBytes > MAX_AGGREGATE_IMAGE_BYTES) {
        return {
          valid: false,
          error: `Aggregate image size across request exceeds ${MAX_AGGREGATE_IMAGE_BYTES / (1024 * 1024)}MB limit.`,
        };
      }
      normalizedImages.push(check.normalizedBase64);
    }

    // Clone message with normalized raw base64 images (never mutates caller's array/objects)
    normalizedMessages.push({
      ...msg,
      images: normalizedImages,
    });
  }

  return { valid: true, totalImageBytes: aggregateBytes, normalizedMessages };
}

/**
 * Validates a resolved capture buffer (e.g. from captureId) for size, aggregate budget, and signature.
 */
export function validateCaptureBuffer(
  buffer: Buffer,
  existingAggregateBytes = 0
): ImageValidationResult {
  if (!buffer || buffer.length === 0) {
    return { valid: false, error: 'Captured image buffer is empty.' };
  }
  if (buffer.length > MAX_SINGLE_IMAGE_BYTES) {
    return {
      valid: false,
      error: `Captured image exceeds ${MAX_SINGLE_IMAGE_BYTES / (1024 * 1024)}MB limit.`,
    };
  }
  if (existingAggregateBytes + buffer.length > MAX_AGGREGATE_IMAGE_BYTES) {
    return {
      valid: false,
      error: `Aggregate image size including capture exceeds ${MAX_AGGREGATE_IMAGE_BYTES / (1024 * 1024)}MB limit.`,
    };
  }
  if (!hasValidImageSignature(buffer)) {
    return {
      valid: false,
      error: 'Captured image does not have a valid JPEG, PNG, WebP, or GIF signature.',
    };
  }
  return { valid: true, totalImageBytes: existingAggregateBytes + buffer.length };
}

/**
 * Shared pre-flight guard for all inference entrypoints (ModelManager and individual Engines).
 * Ensures:
 * 1. Message count and explicit image payloads are valid.
 * 2. Any image-bearing request (explicit messages[].images OR captureId) is REJECTED
 *    before consuming capture tokens or making HTTP calls if the effective model lacks 'vision'.
 */
export function validateInferenceRequestCapabilitiesAndImages(
  params: Pick<InferenceParams, 'messages' | 'captureId' | 'model'>,
  effectiveModel: string
): ImageValidationResult {
  const msgAndImgCheck = validateInferenceMessagesAndImages(params.messages);
  if (!msgAndImgCheck.valid) {
    return msgAndImgCheck;
  }

  const hasExplicitImages = params.messages.some(
    (m) => Array.isArray(m.images) && m.images.length > 0
  );
  const isImageBearing = hasExplicitImages || Boolean(params.captureId);

  if (isImageBearing) {
    const profile = CapabilityRegistry.getInstance().resolveCapabilities(effectiveModel);
    if (!profile.supportsVision) {
      return {
        valid: false,
        error: `Model "${effectiveModel}" does not support vision inputs.`,
      };
    }
  }

  return msgAndImgCheck;
}
