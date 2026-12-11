import { readFile } from './media-utils';
import type { MediaKind } from './types';

const MAX_EDGE = 480;
const JPEG_QUALITY = 0.8;
const TIMEOUT_MS = 8_000;

export interface ThumbnailResult {
  thumb?: string;
  duration?: number;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('缩略图生成超时')),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function drawToJpeg(
  source: CanvasImageSource,
  width: number,
  height: number,
): string | undefined {
  if (!width || !height) return undefined;
  const ratio = Math.min(1, MAX_EDGE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  // JPEG 无透明通道，先铺白底，避免透明 PNG 变成黑底
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('图片加载失败'));
    image.src = url;
  });
}

async function decodeImage(file: File): Promise<string | undefined> {
  try {
    // createImageBitmap 直接解码 File，不经过 URL，也不受 CSP 限制
    const bitmap = await createImageBitmap(file);
    try {
      return drawToJpeg(bitmap, bitmap.width, bitmap.height);
    } finally {
      bitmap.close();
    }
  } catch {
    // 极少数图片 createImageBitmap 解不了，退回浏览器 <img> 解码
    const image = await loadImage(await readFile(file));
    return drawToJpeg(image, image.naturalWidth, image.naturalHeight);
  }
}

function waitForVideo(
  video: HTMLVideoElement,
  event: 'loadeddata' | 'seeked',
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (event === 'loadeddata' && video.readyState >= 2) {
      resolve();
      return;
    }
    const cleanup = (): void => {
      video.removeEventListener(event, onEvent);
      video.removeEventListener('error', onError);
    };
    const onEvent = (): void => {
      cleanup();
      resolve();
    };
    const onError = (): void => {
      cleanup();
      reject(new Error('视频加载失败'));
    };
    video.addEventListener(event, onEvent, { once: true });
    video.addEventListener('error', onError, { once: true });
  });
}

async function videoThumbnail(file: File): Promise<ThumbnailResult> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.src = url;
  // 部分 Chromium 版本对脱离文档的视频抓帧不稳定，挂到屏幕外再移除
  video.style.position = 'fixed';
  video.style.left = '-10px';
  video.style.top = '-10px';
  video.style.width = '1px';
  video.style.height = '1px';
  video.style.opacity = '0';
  video.style.pointerEvents = 'none';
  document.body.appendChild(video);
  try {
    await withTimeout(waitForVideo(video, 'loadeddata'), TIMEOUT_MS);
    const duration =
      Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : undefined;
    const target = duration ? Math.min(1, duration * 0.1) : 0;
    if (target > 0) {
      video.currentTime = target;
      await withTimeout(waitForVideo(video, 'seeked'), TIMEOUT_MS);
    }
    return {
      thumb: drawToJpeg(video, video.videoWidth, video.videoHeight),
      duration,
    };
  } finally {
    video.remove();
    URL.revokeObjectURL(url);
    video.removeAttribute('src');
    video.load();
  }
}

/**
 * 从本地文件生成缩略图；任何失败都返回空结果，不阻断导入。
 */
export async function createThumbnail(
  file: File,
  kind: MediaKind,
): Promise<ThumbnailResult> {
  try {
    if (kind === 'image') {
      return { thumb: await withTimeout(decodeImage(file), TIMEOUT_MS) };
    }
    return await videoThumbnail(file);
  } catch (error) {
    console.warn('[media] 缩略图生成失败:', error);
    return {};
  }
}
