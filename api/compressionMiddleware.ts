import type express from 'express';
import zlib from 'node:zlib';

const COMPRESSIBLE_CONTENT_TYPE =
  /^(text\/(?!event-stream)|application\/(javascript|json|xml|xhtml\+xml|manifest\+json|ld\+json)|image\/svg\+xml)/i;

const MIN_COMPRESS_BYTES = 1024;

export function pickAcceptedEncoding(acceptEncodingHeader: string | undefined): 'br' | 'gzip' | null {
  if (!acceptEncodingHeader) return null;
  const lower = acceptEncodingHeader.toLowerCase();
  if (/\bbr\b/.test(lower)) return 'br';
  if (/\bgzip\b/.test(lower)) return 'gzip';
  return null;
}

export function isCompressibleContentType(contentType: string | number | string[] | undefined): boolean {
  if (!contentType) return false;
  const str = Array.isArray(contentType) ? contentType.join(';') : String(contentType);
  return COMPRESSIBLE_CONTENT_TYPE.test(str.split(';')[0].trim());
}

/**
 * Pure Node.js zlib compression middleware supporting Brotli (br) and gzip
 * for HTML, JS, CSS, JSON, XML, SVG, and plain text responses (excluding SSE).
 * Properly forwards Transform stream backpressure ('drain') so express.static
 * piped file streams never stall.
 */
export function createCompressionMiddleware(): express.RequestHandler {
  return (req, res, next) => {
    if (req.method === 'HEAD') return next();
    const encoding = pickAcceptedEncoding(
      typeof req.headers['accept-encoding'] === 'string'
        ? req.headers['accept-encoding']
        : undefined
    );
    res.vary('Accept-Encoding');
    if (!encoding) return next();

    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    let stream: zlib.BrotliCompress | zlib.Gzip | null = null;
    let decided = false;
    let passthrough = false;

    const decide = (firstChunkLen: number, isEndOnly: boolean) => {
      decided = true;
      const cacheControl = String(res.getHeader('Cache-Control') || '');
      if (
        res.headersSent ||
        res.statusCode === 204 ||
        res.statusCode === 304 ||
        res.getHeader('Content-Encoding') ||
        /\bno-transform\b/i.test(cacheControl) ||
        !isCompressibleContentType(res.getHeader('Content-Type'))
      ) {
        passthrough = true;
        return;
      }

      const contentLenHeader = Number(res.getHeader('Content-Length') || 0);
      if (
        isEndOnly &&
        firstChunkLen < MIN_COMPRESS_BYTES &&
        (!contentLenHeader || contentLenHeader < MIN_COMPRESS_BYTES)
      ) {
        passthrough = true;
        return;
      }
      if (contentLenHeader > 0 && contentLenHeader < MIN_COMPRESS_BYTES) {
        passthrough = true;
        return;
      }

      res.removeHeader('Content-Length');
      res.setHeader('Content-Encoding', encoding);

      stream =
        encoding === 'br'
          ? zlib.createBrotliCompress({
              params: {
                [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
              },
            })
          : zlib.createGzip({level: 6});

      stream.on('data', (chunk: Buffer) => {
        origWrite(chunk);
      });
      stream.on('drain', () => {
        res.emit('drain');
      });
      stream.on('end', () => {
        origEnd();
      });
      stream.on('error', () => {
        try {
          origEnd();
        } catch {
          // ignore
        }
      });

      res.once('close', () => {
        if (stream && !stream.destroyed) {
          stream.destroy();
        }
      });
    };

    const toBuffer = (chunk: unknown, enc?: BufferEncoding): Buffer => {
      if (Buffer.isBuffer(chunk)) return chunk;
      if (typeof chunk === 'string') return Buffer.from(chunk, enc || 'utf8');
      if (chunk instanceof Uint8Array) return Buffer.from(chunk);
      return Buffer.alloc(0);
    };

    const resAny = res as unknown as {
      write: (
        chunk: unknown,
        encOrCb?: BufferEncoding | ((error?: Error | null) => void),
        cb?: (error?: Error | null) => void
      ) => boolean;
      end: (
        chunk?: unknown,
        encOrCb?: BufferEncoding | (() => void),
        cb?: () => void
      ) => express.Response;
    };

    resAny.write = function (
      chunk: unknown,
      encOrCb?: BufferEncoding | ((error?: Error | null) => void),
      cb?: (error?: Error | null) => void
    ): boolean {
      const enc = typeof encOrCb === 'string' ? encOrCb : undefined;
      const callback = typeof encOrCb === 'function' ? encOrCb : cb;
      const buf = chunk != null ? toBuffer(chunk, enc) : Buffer.alloc(0);

      if (!decided) {
        decide(buf.length, false);
      }
      if (passthrough || !stream) {
        return origWrite(chunk as string | Uint8Array, enc as BufferEncoding, callback);
      }
      if (buf.length > 0) {
        return stream.write(buf, callback);
      }
      if (callback) callback(null);
      return true;
    };

    resAny.end = function (
      chunk?: unknown,
      encOrCb?: BufferEncoding | (() => void),
      cb?: () => void
    ): express.Response {
      const hasChunk = typeof chunk !== 'function' && chunk !== undefined && chunk !== null;
      const enc = typeof encOrCb === 'string' ? encOrCb : undefined;
      const callback =
        typeof chunk === 'function'
          ? (chunk as () => void)
          : typeof encOrCb === 'function'
            ? encOrCb
            : cb;
      const buf = hasChunk ? toBuffer(chunk, enc) : Buffer.alloc(0);

      if (!decided) {
        decide(buf.length, true);
      }
      if (passthrough || !stream) {
        if (hasChunk) {
          origEnd(chunk as string | Uint8Array, enc as BufferEncoding, callback);
        } else {
          origEnd(callback);
        }
        return res;
      }

      if (callback) {
        stream.once('end', callback);
      }
      if (buf.length > 0) {
        stream.end(buf);
      } else {
        stream.end();
      }
      return res;
    };

    next();
  };
}
