import { withSentryConfig } from "@sentry/nextjs";

// Blog images still stored by Directus itself (storage `local`, uploaded before R2) are served from
// <DIRECTUS_PUBLIC_URL>/assets/<id>; allow that host for next/image. Files in R2 use images.<domain>.
const directusAssets = (() => {
  try {
    const url = new URL(process.env.DIRECTUS_PUBLIC_URL || '');
    return [{ protocol: url.protocol.replace(':', ''), hostname: url.hostname, ...(url.port ? { port: url.port } : {}), pathname: '/assets/**' }];
  } catch {
    return [];
  }
})();

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Keep the DB driver out of the server bundle (src/lib/db.js).
  serverExternalPackages: ['knex', 'pg'],
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.daisy-jewellery.com.ua',
        pathname: '/**',
      },
      ...directusAssets,
    ],
    minimumCacheTTL: 60 * 60 * 24 * 7,
    // Next.js 16 only allows quality 75 by default; keep the qualities used by
    // existing <Image quality={...}> props so rendering is unchanged.
    qualities: [35, 75, 85, 90],
    // local development: Directus runs on localhost (private address), which next/image refuses otherwise
    dangerouslyAllowLocalIP: process.env.NODE_ENV !== 'production',
  },
  // Category listings no longer have numbered pages: /uk/kabluchki/2 → /uk/kabluchki
  // (query string is kept). 301 so search engines move the old URLs' signals over.
  async redirects() {
    return [
      {
        source: '/:lang(uk|ru)/:category(kabluchki|koltsa|serezhky|sergi|kolye|braslety)/:page(\\d+)',
        destination: '/:lang/:category',
        statusCode: 301,
      },
    ];
  },
};

// Sentry configuration for source maps and error tracking
// SENTRY_AUTH_TOKEN is required for source map uploads during build
// Get it from: Sentry Dashboard → Settings → Auth Tokens → Create New Token
const sentryWebpackPluginOptions = {
  // Sentry organization and project (set via env vars)
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,

  // Auth token for uploading source maps (required for production builds)
  // Set SENTRY_AUTH_TOKEN in your CI/CD or build environment
  authToken: process.env.SENTRY_AUTH_TOKEN,

  // Only upload source maps in production builds
  silent: !process.env.SENTRY_AUTH_TOKEN,

  // Upload source maps to Sentry for better stack traces
  widenClientFileUpload: true,

  // Hide source maps from browser DevTools (recommended for production)
  hideSourceMaps: true,

  // Webpack-specific Sentry options
  bundleSizeOptimizations: {
    excludeDebugStatements: true,
    excludeReplayIframe: true,
    excludeReplayShadowDom: true,
  },
};

// Wrap Next.js config with Sentry
// Source maps are uploaded during build when SENTRY_AUTH_TOKEN is set
export default withSentryConfig(nextConfig, sentryWebpackPluginOptions);
