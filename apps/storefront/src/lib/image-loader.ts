export const OPTIMIZABLE_WIDTHS = [320, 600, 1080, 1920] as const;

export type OptimizableWidth = (typeof OPTIMIZABLE_WIDTHS)[number];
export type ImageFormat = 'auto' | 'avif' | 'webp' | 'jpeg' | 'png';

export const DEFAULT_IMAGE_QUALITY = 75;
export const DEFAULT_IMAGE_WIDTH: OptimizableWidth = 1080;
export const IMAGE_ENDPOINT = '/api/img';

const OPTIMIZABLE_EXTENSION = /\.(?:jpe?g|png|webp|avif)(?:$|[?#])/i;
const VALID_WIDTHS = new Set<number>(OPTIMIZABLE_WIDTHS);

type RemoteSourceRule = {
  origin: string;
  pathPrefix: string;
};

function parseRemoteSourceRules(raw: string): RemoteSourceRule[] {
  const rules: RemoteSourceRule[] = [];
  for (const entry of raw.split(',')) {
    const value = entry.trim();
    if (!value) continue;
    try {
      const url = new URL(value);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
      rules.push({
        origin: url.origin,
        pathPrefix: url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`,
      });
    } catch {
      continue;
    }
  }
  return rules;
}

const backendUrl = process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL || 'http://localhost:9000';
const extraAllowedSources = process.env.NEXT_PUBLIC_IMAGE_OPTIMIZER_ALLOWED_SOURCES || '';
const remoteSourceRules = parseRemoteSourceRules(
  `${backendUrl.replace(/\/+$/, '')}/static/,${extraAllowedSources}`,
);

export function isSafeLocalImagePath(src: string): boolean {
  if (!src.startsWith('/images/') || src.startsWith('//')) return false;
  const pathname = src.split(/[?#]/, 1)[0] ?? '';
  if (!pathname.startsWith('/images/') || pathname.includes('\\') || pathname.includes('\0')) {
    return false;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  if (!decoded.startsWith('/images/') || decoded.includes('\\') || decoded.includes('\0')) {
    return false;
  }
  return !decoded.split('/').some((segment) => segment === '..' || segment === '.');
}

export function isOptimizableImageSrc(src: string): boolean {
  if (!src || !OPTIMIZABLE_EXTENSION.test(src)) return false;
  if (src.startsWith('/images/')) return isSafeLocalImagePath(src);
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  if (url.pathname.includes('\\') || url.pathname.includes('\0')) return false;
  return remoteSourceRules.some(
    (rule) => rule.origin === url.origin && url.pathname.startsWith(rule.pathPrefix),
  );
}

export function normalizeImageQuality(quality: number | undefined): number {
  if (typeof quality !== 'number' || !Number.isInteger(quality)) return DEFAULT_IMAGE_QUALITY;
  if (quality < 1 || quality > 100) return DEFAULT_IMAGE_QUALITY;
  return quality;
}

export function isValidImageWidth(width: number): width is OptimizableWidth {
  return VALID_WIDTHS.has(width);
}

export function buildImageUrl(
  src: string,
  width: number,
  quality = DEFAULT_IMAGE_QUALITY,
  format: ImageFormat = 'auto',
): string {
  const params = new URLSearchParams({
    src,
    w: String(width),
    q: String(normalizeImageQuality(quality)),
  });
  if (format !== 'auto') params.set('fmt', format);
  return `${IMAGE_ENDPOINT}?${params.toString()}`;
}

export function getOptimizedImageSource(
  src: string,
  options: { quality?: number; unoptimized?: boolean } = {},
): { src: string; srcSet?: string } {
  if (options.unoptimized || !isOptimizableImageSrc(src)) return { src };
  const quality = normalizeImageQuality(options.quality);
  const srcSet = OPTIMIZABLE_WIDTHS.map(
    (width) => `${buildImageUrl(src, width, quality)} ${width}w`,
  ).join(', ');
  return {
    src: buildImageUrl(src, DEFAULT_IMAGE_WIDTH, quality),
    srcSet,
  };
}
