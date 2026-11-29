/**
 * @fileoverview Sentry initialisation. This file MUST be the first import in
 * `main.ts` so Sentry can instrument other libraries before they load.
 *
 * Sentry is off unless `SENTRY_DSN` is set, so local development and tests send
 * nothing. Personal data is not sent: user details, IP addresses, cookies, request
 * headers and request bodies are stripped before an event leaves the server.
 * @module instrument
 */

import * as Sentry from '@sentry/nestjs';

const dsn = process.env.SENTRY_DSN?.trim();

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
    // Optional: set to a commit SHA or version so errors are grouped per release.
    release: process.env.SENTRY_RELEASE || undefined,
    // Performance tracing is off by default to save quota; raise it (0.0 - 1.0) to enable.
    tracesSampleRate: parseFloat(process.env.SENTRY_TRACES_SAMPLE_RATE || '0'),
    beforeSend(event) {
      // This API handles passwords, tokens and children's records: drop request
      // bodies, headers, cookies and query strings from every event.
      if (event.request) {
        delete event.request.data;
        delete event.request.headers;
        delete event.request.cookies;
        delete event.request.query_string;
      }
      // Never send user details or IP addresses.
      delete event.user;
      return event;
    },
  });
}
