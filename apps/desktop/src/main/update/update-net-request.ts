import { net } from 'electron';
import type {
  HttpRequestFactory,
  HttpRequestLike,
} from './update-http-downloader';

/** 生产环境：Electron net，自动走系统代理并跟随 GitHub 的 30x 重定向。 */
export const electronRequestFactory: HttpRequestFactory = (url) =>
  net.request({ url, redirect: 'follow' }) as unknown as HttpRequestLike;
