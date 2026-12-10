import fs from 'node:fs';
import { Readable } from 'node:stream';
import { app, protocol } from 'electron';
import {
  MEDIA_SCHEME,
  mediaContentType,
  parseRange,
  resolveMediaFile,
} from './media-assets';
import { isAllowedRequestOrigin } from './protocol/request-origin';

export function registerMediaProtocol(mediaRoot: string): void {
  protocol.handle(MEDIA_SCHEME, async (request) => {
    if (
      !isAllowedRequestOrigin(request.headers.get('Origin'), {
        isPackaged: app.isPackaged,
      })
    ) {
      return new Response('Forbidden', { status: 403 });
    }
    const filePath = resolveMediaFile(mediaRoot, request.url);
    if (!filePath) return new Response('Not found', { status: 404 });

    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(filePath);
    } catch {
      return new Response('Not found', { status: 404 });
    }
    if (!stat.isFile()) return new Response('Not found', { status: 404 });

    const contentType = mediaContentType(filePath);
    const headers = new Headers({
      'Content-Type': contentType ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=3600',
    });

    const range = parseRange(request.headers.get('range'), stat.size);
    if (range === 'invalid') {
      return new Response('Range Not Satisfiable', {
        status: 416,
        headers: { 'Content-Range': `bytes */${stat.size}` },
      });
    }

    if (range) {
      headers.set('Content-Length', String(range.end - range.start + 1));
      headers.set(
        'Content-Range',
        `bytes ${range.start}-${range.end}/${stat.size}`,
      );
      const stream = fs.createReadStream(filePath, {
        start: range.start,
        end: range.end,
      });
      return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
        status: 206,
        headers,
      });
    }

    headers.set('Content-Length', String(stat.size));
    const stream = fs.createReadStream(filePath);
    return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
      status: 200,
      headers,
    });
  });
}
