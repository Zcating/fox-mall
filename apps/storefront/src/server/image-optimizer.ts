import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp, { type Metadata } from 'sharp';

import {
  DEFAULT_IMAGE_QUALITY,
  isValidImageWidth,
  isSafeLocalImagePath,
  normalizeImageQuality,
  type ImageFormat,
  type OptimizableWidth,
} from '@/lib/image-loader';

type OutputFormat = 'avif' | 'webp' | 'jpeg' | 'png';
type SourceFormat = OutputFormat;
type SourceTarget =
  | { kind: 'local'; pathname: string; cacheId: string }
  | { kind: 'remote'; url: URL; cacheId: string };

type RemoteSourceRule = {
  origin: string;
  pathPrefix: string;
};

type ImageParams = {
  src: string;
  width: OptimizableWidth;
  quality: number;
  format: ImageFormat;
};

class ImageRequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const MAX_SOURCE_BYTES = 25 * 1024 * 1024;
const MAX_SOURCE_DIMENSION = 8192;
const MAX_INPUT_PIXELS = 50_000_000;
const SOURCE_TIMEOUT_MS = 10_000;
const CACHE_CONTROL = 'public, max-age=31536000, immutable';
const CONTENT_TYPES: Record<OutputFormat, string> = {
  avif: 'image/avif',
  webp: 'image/webp',
  jpeg: 'image/jpeg',
  png: 'image/png',
};
const VALID_FORMATS = new Set<ImageFormat>(['auto', 'avif', 'webp', 'jpeg', 'png']);

function configuredConcurrency(): number {
  const parsed = Number(process.env.IMAGE_OPTIMIZER_CONCURRENCY);
  if (!Number.isFinite(parsed) || parsed < 1) return 4;
  return Math.min(Math.floor(parsed), 16);
}

const MAX_CONCURRENCY = configuredConcurrency();
let activeJobs = 0;
const waiters: Array<() => void> = [];

function acquireSlot(): Promise<void> {
  if (activeJobs < MAX_CONCURRENCY) {
    activeJobs += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    waiters.push(resolve);
  });
}

function releaseSlot(): void {
  const next = waiters.shift();
  if (next) next();
  else activeJobs = Math.max(0, activeJobs - 1);
}

async function withSlot<T>(task: () => Promise<T>): Promise<T> {
  await acquireSlot();
  try {
    return await task();
  } finally {
    releaseSlot();
  }
}

function errorResponse(status: number, message: string): Response {
  return Response.json(
    { error: message },
    { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
  );
}

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function parseImageParams(url: URL): ImageParams {
  const src = url.searchParams.get('src');
  if (!src) throw new ImageRequestError(400, 'Missing src parameter');
  if (src.length > 2048 || hasControlCharacters(src)) {
    throw new ImageRequestError(400, 'Invalid src parameter');
  }

  const widthRaw = url.searchParams.get('w');
  if (!widthRaw || !/^\d+$/.test(widthRaw)) {
    throw new ImageRequestError(400, 'Invalid w parameter');
  }
  const width = Number(widthRaw);
  if (!isValidImageWidth(width)) {
    throw new ImageRequestError(400, 'Unsupported width');
  }

  const qualityRaw = url.searchParams.get('q');
  let quality = DEFAULT_IMAGE_QUALITY;
  if (qualityRaw !== null) {
    if (!/^\d+$/.test(qualityRaw)) throw new ImageRequestError(400, 'Invalid q parameter');
    quality = normalizeImageQuality(Number(qualityRaw));
    if (quality !== Number(qualityRaw)) throw new ImageRequestError(400, 'Invalid q parameter');
  }

  const formatRaw = url.searchParams.get('fmt') ?? 'auto';
  if (!VALID_FORMATS.has(formatRaw as ImageFormat)) {
    throw new ImageRequestError(400, 'Invalid fmt parameter');
  }

  return { src, width, quality, format: formatRaw as ImageFormat };
}

function configuredBackendOrigin(): string {
  const raw =
    process.env.MEDUSA_BACKEND_URL ||
    process.env.NEXT_PUBLIC_MEDUSA_BACKEND_URL ||
    'http://localhost:8010';
  try {
    const url = new URL(raw);
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin;
  } catch {
    return 'http://localhost:8010';
  }
  return 'http://localhost:8010';
}

function remoteSourceRules(): RemoteSourceRule[] {
  const rules: RemoteSourceRule[] = [{ origin: configuredBackendOrigin(), pathPrefix: '/static/' }];
  const raw = [
    process.env.IMAGE_OPTIMIZER_ALLOWED_SOURCES,
    process.env.NEXT_PUBLIC_IMAGE_OPTIMIZER_ALLOWED_SOURCES,
  ]
    .filter(Boolean)
    .join(',');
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

function hasUnsafePath(pathname: string): boolean {
  if (pathname.includes('\\') || pathname.includes('\0')) return true;
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return true;
  }
  if (decoded.includes('\\') || decoded.includes('\0')) return true;
  return decoded.split('/').some((segment) => segment === '..' || segment === '.');
}

function resolveSourceTarget(src: string): SourceTarget {
  if (src.startsWith('/images/')) {
    if (!isSafeLocalImagePath(src)) throw new ImageRequestError(400, 'Invalid source path');
    const pathname = src.split(/[?#]/, 1)[0] ?? '';
    return { kind: 'local', pathname, cacheId: `local:${pathname}` };
  }

  let url: URL;
  try {
    url = new URL(src);
  } catch {
    throw new ImageRequestError(400, 'Invalid src parameter');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ImageRequestError(403, 'Source not allowed');
  }
  if (url.username || url.password || hasUnsafePath(url.pathname)) {
    throw new ImageRequestError(403, 'Source not allowed');
  }
  const allowed = remoteSourceRules().some(
    (rule) => rule.origin === url.origin && url.pathname.startsWith(rule.pathPrefix),
  );
  if (!allowed) throw new ImageRequestError(403, 'Source not allowed');
  return { kind: 'remote', url, cacheId: `remote:${url.origin}${url.pathname}${url.search}` };
}

function publicDirs(): string[] {
  const dirs: string[] = [];
  if (process.env.IMAGE_OPTIMIZER_PUBLIC_DIR) {
    dirs.push(path.resolve(process.env.IMAGE_OPTIMIZER_PUBLIC_DIR));
  }
  const cwd = process.cwd();
  dirs.push(path.join(cwd, 'public'), path.join(cwd, '.output', 'public'));
  return dirs;
}

async function resolveLocalImageFile(pathname: string): Promise<string | null> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const relative = decoded.replace(/^\/+/, '');
  for (const publicDir of publicDirs()) {
    const imagesRoot = path.resolve(publicDir, 'images');
    const candidate = path.resolve(publicDir, relative);
    const relativeToImages = path.relative(imagesRoot, candidate);
    if (relativeToImages.startsWith('..') || path.isAbsolute(relativeToImages)) continue;
    try {
      const info = await stat(candidate);
      if (!info.isFile()) continue;
      const [realFile, realRoot] = await Promise.all([realpath(candidate), realpath(imagesRoot)]);
      const realRelative = path.relative(realRoot, realFile);
      if (realRelative.startsWith('..') || path.isAbsolute(realRelative)) continue;
      return realFile;
    } catch {
      continue;
    }
  }
  return null;
}

async function loadSource(target: SourceTarget): Promise<{ buffer: Buffer; cacheId: string }> {
  if (target.kind === 'local') {
    const filePath = await resolveLocalImageFile(target.pathname);
    if (!filePath) throw new ImageRequestError(404, 'Source not found');
    let info: Awaited<ReturnType<typeof stat>>;
    try {
      info = await stat(filePath);
    } catch {
      throw new ImageRequestError(404, 'Source not found');
    }
    if (info.size > MAX_SOURCE_BYTES) throw new ImageRequestError(413, 'Source too large');
    try {
      const buffer = await readFile(filePath);
      return { buffer, cacheId: target.cacheId };
    } catch {
      throw new ImageRequestError(404, 'Source not found');
    }
  }

  let response: Response;
  try {
    response = await fetch(target.url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
      headers: { accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.5' },
    });
  } catch {
    throw new ImageRequestError(502, 'Failed to fetch source image');
  }
  if (response.status === 404) throw new ImageRequestError(404, 'Source not found');
  if (response.status < 200 || response.status >= 300) {
    throw new ImageRequestError(502, 'Upstream image error');
  }
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType && !contentType.startsWith('image/')) {
    throw new ImageRequestError(415, 'Source is not an image');
  }
  const contentLength = Number(response.headers.get('content-length') || '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_SOURCE_BYTES) {
    throw new ImageRequestError(413, 'Source too large');
  }
  const arrayBuffer = await response.arrayBuffer();
  if (arrayBuffer.byteLength > MAX_SOURCE_BYTES) {
    throw new ImageRequestError(413, 'Source too large');
  }
  return {
    buffer: Buffer.from(arrayBuffer),
    cacheId: target.cacheId,
  };
}

function sourceFormatOf(metadata: Metadata): SourceFormat | null {
  if (metadata.format === 'jpeg') return 'jpeg';
  if (metadata.format === 'png') return 'png';
  if (metadata.format === 'webp') return 'webp';
  if (metadata.format === 'heif' && metadata.compression === 'av1') return 'avif';
  return null;
}

function validateSourceDimensions(metadata: Metadata): void {
  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  if (width <= 0 || height <= 0) {
    throw new ImageRequestError(415, 'Source is not a supported image');
  }
  if (
    width > MAX_SOURCE_DIMENSION ||
    height > MAX_SOURCE_DIMENSION ||
    width * height > MAX_INPUT_PIXELS
  ) {
    throw new ImageRequestError(413, 'Source dimensions exceed limit');
  }
}

function parseAcceptWeights(header: string | null): Record<string, number> {
  const weights: Record<string, number> = {};
  if (!header) return weights;
  for (const part of header.split(',')) {
    const [mediaTypeRaw, ...params] = part.trim().split(';');
    const mediaType = mediaTypeRaw?.trim().toLowerCase();
    if (!mediaType) continue;
    let quality = 1;
    for (const param of params) {
      const [key, value] = param.trim().split('=');
      if (key?.trim().toLowerCase() === 'q' && value !== undefined) {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) quality = parsed;
      }
    }
    weights[mediaType] = quality;
  }
  return weights;
}

function negotiateFormat(
  accept: string | null,
  requested: ImageFormat,
  sourceFormat: SourceFormat,
): OutputFormat {
  if (requested !== 'auto') return requested;
  const weights = parseAcceptWeights(accept);
  const avifQuality = weights['image/avif'] ?? 0;
  const webpQuality = weights['image/webp'] ?? 0;
  if (avifQuality > 0 && avifQuality >= webpQuality) return 'avif';
  if (webpQuality > 0) return 'webp';
  return sourceFormat;
}

function cacheDirectory(): string {
  if (process.env.IMAGE_OPTIMIZER_CACHE_DIR) {
    return path.resolve(process.env.IMAGE_OPTIMIZER_CACHE_DIR);
  }
  return path.join(process.cwd(), '.cache', 'images');
}

function cacheFilePath(
  cacheId: string,
  width: number,
  quality: number,
  format: OutputFormat,
): string {
  const hash = createHash('sha256').update(cacheId).digest('hex');
  const extension = format === 'jpeg' ? 'jpg' : format;
  return path.join(cacheDirectory(), hash.slice(0, 2), hash, `${width}-q${quality}.${extension}`);
}

async function readCachedVariant(cachePath: string): Promise<Buffer | null> {
  try {
    return await readFile(cachePath);
  } catch {
    return null;
  }
}

async function writeCachedVariant(cachePath: string, data: Buffer): Promise<void> {
  const directory = path.dirname(cachePath);
  await mkdir(directory, { recursive: true });
  const temporary = `${cachePath}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await writeFile(temporary, data);
    await rename(temporary, cachePath);
  } catch {
    await unlink(temporary).catch(() => {});
    const existing = await readCachedVariant(cachePath);
    if (!existing) throw new Error('Failed to write image cache');
  }
}

async function encodeVariant(
  buffer: Buffer,
  params: ImageParams,
  format: OutputFormat,
): Promise<Buffer> {
  let pipeline = sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
    .rotate()
    .resize({ width: params.width, withoutEnlargement: true });

  if (format === 'avif') {
    pipeline = pipeline.avif({ quality: params.quality, effort: 4 });
  } else if (format === 'webp') {
    pipeline = pipeline.webp({ quality: params.quality, effort: 4 });
  } else if (format === 'jpeg') {
    pipeline = pipeline.flatten({ background: '#ffffff' }).jpeg({ quality: params.quality, mozjpeg: true });
  } else {
    pipeline = pipeline.png({ quality: params.quality, compressionLevel: 9, palette: true });
  }
  return pipeline.toBuffer();
}

export async function handleImageRequest(request: Request): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return errorResponse(405, 'Method not allowed');
  }

  try {
    const params = parseImageParams(new URL(request.url));
    const target = resolveSourceTarget(params.src);
    const source = await loadSource(target);

    let metadata: Metadata;
    try {
      metadata = await sharp(source.buffer, {
        limitInputPixels: MAX_INPUT_PIXELS,
        failOn: 'error',
      }).metadata();
    } catch {
      throw new ImageRequestError(415, 'Source is not a supported image');
    }

    const sourceFormat = sourceFormatOf(metadata);
    if (!sourceFormat) throw new ImageRequestError(415, 'Source is not a supported image');
    validateSourceDimensions(metadata);

    const format = negotiateFormat(request.headers.get('accept'), params.format, sourceFormat);
    const cachePath = cacheFilePath(source.cacheId, params.width, params.quality, format);
    let output = await readCachedVariant(cachePath);
    if (!output) {
      output = await withSlot(() => encodeVariant(source.buffer, params, format));
      await writeCachedVariant(cachePath, output).catch(() => {});
    }

    const headers: Record<string, string> = {
      'Content-Type': CONTENT_TYPES[format],
      'Content-Length': String(output.byteLength),
      'Cache-Control': CACHE_CONTROL,
      Vary: 'Accept',
      'X-Content-Type-Options': 'nosniff',
    };
    if (request.method === 'HEAD') return new Response(null, { status: 200, headers });
    return new Response(new Uint8Array(output), { status: 200, headers });
  } catch (error) {
    if (error instanceof ImageRequestError) return errorResponse(error.status, error.message);
    return errorResponse(500, 'Image optimization failed');
  }
}
