import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, stat, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

import { getOptimizedImageSource, isOptimizableImageSrc } from '@/lib/image-loader';
import { handleImageRequest } from '@/server/image-optimizer';

const ENDPOINT = 'http://localhost:8013/api/img';
const originalEnv = {
  backend: process.env.MEDUSA_BACKEND_URL,
  cache: process.env.IMAGE_OPTIMIZER_CACHE_DIR,
  publicDir: process.env.IMAGE_OPTIMIZER_PUBLIC_DIR,
};

const imageRequest = (query: string, headers: Record<string, string> = {}) =>
  handleImageRequest(new Request(`${ENDPOINT}?${query}`, { headers }));

afterEach(() => {
  if (originalEnv.backend === undefined) delete process.env.MEDUSA_BACKEND_URL;
  else process.env.MEDUSA_BACKEND_URL = originalEnv.backend;
  if (originalEnv.cache === undefined) delete process.env.IMAGE_OPTIMIZER_CACHE_DIR;
  else process.env.IMAGE_OPTIMIZER_CACHE_DIR = originalEnv.cache;
  if (originalEnv.publicDir === undefined) delete process.env.IMAGE_OPTIMIZER_PUBLIC_DIR;
  else process.env.IMAGE_OPTIMIZER_PUBLIC_DIR = originalEnv.publicDir;
});

describe('image loader source selection', () => {
  it('only builds optimized sources for whitelisted images', () => {
    expect(isOptimizableImageSrc('/images/hero/Image.jpg')).toBe(true);
    expect(isOptimizableImageSrc('http://localhost:8010/static/cloudpeak-starlet-sandal-1.png')).toBe(true);
    expect(isOptimizableImageSrc('https://cdn.jsdelivr.net/gh/mercurjs/mercur@main/static/item.png')).toBe(false);
    expect(isOptimizableImageSrc('https://example.com/static/item.png')).toBe(false);
    expect(isOptimizableImageSrc('http://localhost:9999/static/item.png')).toBe(false);
    expect(isOptimizableImageSrc('/images/placeholder.svg')).toBe(false);

    const direct = { src: 'https://example.com/static/item.png' };
    expect(getOptimizedImageSource(direct.src, { quality: 75 })).toEqual(direct);
    expect(getOptimizedImageSource('/images/hero/Image.jpg', { unoptimized: true })).toEqual({
      src: '/images/hero/Image.jpg',
    });

    const local = getOptimizedImageSource('/images/hero/Image.jpg', { quality: 50 });
    expect(local.src).toContain('/api/img?');
    expect(local.src).toContain('w=1080');
    expect(local.src).toContain('q=50');
    expect(local.srcSet).toContain('w=320');
    expect(local.srcSet).toContain('w=600');
    expect(local.srcSet).toContain('w=1080');
    expect(local.srcSet).toContain('w=1920');
  });
});

describe('image optimizer endpoint', () => {
  it('rejects hosts outside the allowlist', async () => {
    const external = await imageRequest(
      `src=${encodeURIComponent('https://example.com/static/hero.jpg')}&w=600`,
    );
    expect(external.status).toBe(403);

    const wrongPath = await imageRequest(
      `src=${encodeURIComponent('http://localhost:8010/admin/hero.jpg')}&w=600`,
    );
    expect(wrongPath.status).toBe(403);

    const otherPort = await imageRequest(
      `src=${encodeURIComponent('http://localhost:9999/static/hero.jpg')}&w=600`,
    );
    expect(otherPort.status).toBe(403);
  });

  it('rejects invalid parameters', async () => {
    const queries = [
      'w=600',
      'src=%2Fimages%2Fhero%2FImage.jpg',
      'src=%2Fimages%2Fhero%2FImage.jpg&w=601',
      'src=%2Fimages%2Fhero%2FImage.jpg&w=abc',
      'src=%2Fimages%2Fhero%2FImage.jpg&w=600&q=0',
      'src=%2Fimages%2Fhero%2FImage.jpg&w=600&q=101',
      'src=%2Fimages%2Fhero%2FImage.jpg&w=600&q=high',
      'src=%2Fimages%2Fhero%2FImage.jpg&w=600&fmt=bmp',
      'src=%2Fimages%2F..%2Fpackage.json&w=600',
    ];
    const responses = await Promise.all(queries.map((query) => imageRequest(query)));
    for (const response of responses) {
      expect(response.status).toBe(400);
    }
  });

  it('returns 404 for missing sources', async () => {
    const response = await imageRequest(
      `src=${encodeURIComponent('/images/does-not-exist.png')}&w=600`,
    );
    expect(response.status).toBe(404);
  });

  it('maps upstream 404 to 404', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (() =>
      Promise.resolve(new Response(null, { status: 404 }))) as unknown as typeof fetch;
    try {
      const response = await imageRequest(
        `src=${encodeURIComponent('http://localhost:8010/static/missing.png')}&w=600`,
      );
      expect(response.status).toBe(404);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('rejects non-image content', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'storefront-img-test-'));
    try {
      await mkdir(path.join(dir, 'images'), { recursive: true });
      await writeFile(path.join(dir, 'images', 'fake.jpg'), 'not an image');
      process.env.IMAGE_OPTIMIZER_PUBLIC_DIR = dir;
      const response = await imageRequest(
        `src=${encodeURIComponent('/images/fake.jpg')}&w=600`,
      );
      expect(response.status).toBe(415);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('optimizes whitelisted local images with negotiated format and cache headers', async () => {
    const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'storefront-img-cache-'));
    const sourceSize = (await stat(path.resolve('public/images/hero/Image.jpg'))).size;
    try {
      process.env.IMAGE_OPTIMIZER_CACHE_DIR = cacheDir;
      const avif = await imageRequest(
        `src=${encodeURIComponent('/images/hero/Image.jpg')}&w=600&q=50`,
        { accept: 'image/avif,image/webp,*/*' },
      );
      expect(avif.status).toBe(200);
      expect(avif.headers.get('content-type')).toBe('image/avif');
      expect(avif.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
      expect(avif.headers.get('vary')).toBe('Accept');
      const avifBuffer = Buffer.from(await avif.arrayBuffer());
      expect(avifBuffer.byteLength).toBeLessThan(sourceSize);
      const avifMetadata = await sharp(avifBuffer).metadata();
      expect(avifMetadata.format).toBe('heif');
      expect(avifMetadata.width).toBe(600);

      const webp = await imageRequest(
        `src=${encodeURIComponent('/images/hero/Image.jpg')}&w=600&q=50`,
        { accept: 'image/webp' },
      );
      expect(webp.status).toBe(200);
      expect(webp.headers.get('content-type')).toBe('image/webp');
      const webpBuffer = Buffer.from(await webp.arrayBuffer());
      expect(webpBuffer.byteLength).toBeLessThan(sourceSize);
      const webpMetadata = await sharp(webpBuffer).metadata();
      expect(webpMetadata.format).toBe('webp');
      expect(webpMetadata.width).toBe(600);
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  });
});
