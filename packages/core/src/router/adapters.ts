/**
 * Framework adapters for the Vertebra router.
 *
 * These adapters translate Express / Fastify request/response objects into the
 * framework-agnostic {@link VertebraRequest} / {@link VertebraResponse} types
 * used by {@link VertebraRouter}.
 *
 * IMPORTANT: Neither Express nor Fastify are imported — the adapters rely only
 * on duck-typing so they have zero external dependencies.
 */

import { VertebraRouter } from './router.js';
import type { RouterOptions, VertebraRequest, VertebraResponse } from './types.js';

// ---------------------------------------------------------------------------
// Express middleware
// ---------------------------------------------------------------------------

/**
 * Create an Express-compatible middleware function.
 *
 * ```ts
 * import express from 'express';
 * import { createExpressMiddleware } from '@vertebra/core';
 *
 * const app = express();
 * app.use(express.json());
 * app.use(createExpressMiddleware({ storage, executor }));
 * ```
 */
export function createExpressMiddleware(
  options: RouterOptions,
): (req: unknown, res: unknown, next: unknown) => void {
  const router = new VertebraRouter(options);

  return (rawReq: unknown, rawRes: unknown, rawNext: unknown) => {
    // Duck-type the Express request
    const req = rawReq as {
      method: string;
      path: string;
      originalUrl?: string;
      params?: Record<string, string>;
      query?: Record<string, string>;
      body?: unknown;
      headers: Record<string, string | string[] | undefined>;
    };
    const res = rawRes as {
      status(code: number): unknown;
      json(data: unknown): void;
      send(data: string): void;
    };
    const next = rawNext as () => void;

    // Build the path — use originalUrl when available to preserve the full
    // mount path, but strip query strings.
    const fullPath = (req.originalUrl ?? req.path).split('?')[0]!;

    const vertebraReq: VertebraRequest = {
      method: req.method,
      path: fullPath,
      params: req.params ?? {},
      query: (req.query ?? {}) as Record<string, string>,
      body: req.body ?? null,
      headers: req.headers,
    };

    const vertebraRes: VertebraResponse = {
      status(code: number) {
        res.status(code);
        return vertebraRes;
      },
      json(data: unknown) {
        res.json(data);
      },
      send(data: string) {
        res.send(data);
      },
    };

    router
      .handle(vertebraReq, vertebraRes)
      .then((handled) => {
        if (!handled) next();
      })
      .catch(() => {
        // The router already sends 500 errors itself; this catch is just
        // a safety net.
        next();
      });
  };
}

// ---------------------------------------------------------------------------
// Fastify plugin
// ---------------------------------------------------------------------------

/**
 * Create a Fastify-compatible plugin function.
 *
 * ```ts
 * import Fastify from 'fastify';
 * import { createFastifyPlugin } from '@vertebra/core';
 *
 * const app = Fastify();
 * app.register(createFastifyPlugin({ storage, executor }));
 * ```
 */
export function createFastifyPlugin(
  options: RouterOptions,
): (
  fastify: unknown,
  opts: unknown,
  done: (err?: Error) => void,
) => void {
  const router = new VertebraRouter(options);

  return (rawFastify: unknown, _opts: unknown, done: (err?: Error) => void) => {
    const fastify = rawFastify as {
      addHook(
        name: string,
        handler: (req: unknown, reply: unknown, done: () => void) => void,
      ): void;
    };

    fastify.addHook(
      'onRequest',
      (rawReq: unknown, rawReply: unknown, hookDone: () => void) => {
        const req = rawReq as {
          method: string;
          url: string;
          params?: Record<string, string>;
          query?: Record<string, string>;
          body?: unknown;
          headers: Record<string, string | string[] | undefined>;
        };
        const reply = rawReply as {
          code(code: number): unknown;
          send(data: unknown): void;
          hijack(): void;
        };

        // Strip query string from URL
        const path = req.url.split('?')[0]!;

        const vertebraReq: VertebraRequest = {
          method: req.method,
          path,
          params: req.params ?? {},
          query: (req.query ?? {}) as Record<string, string>,
          body: req.body ?? null,
          headers: req.headers,
        };

        let statusCode = 200;
        const vertebraRes: VertebraResponse = {
          status(code: number) {
            statusCode = code;
            return vertebraRes;
          },
          json(data: unknown) {
            reply.code(statusCode);
            reply.send(data);
          },
          send(data: string) {
            reply.code(statusCode);
            reply.send(data);
          },
        };

        router
          .handle(vertebraReq, vertebraRes)
          .then((handled) => {
            if (!handled) hookDone();
          })
          .catch(() => {
            hookDone();
          });
      },
    );

    done();
  };
}
