import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

// Browser calls go to /api/* on the web origin and are proxied to the NestJS API,
// so the API needs no CORS setup and its URL never reaches client code.
const apiUrl = process.env.API_URL ?? 'http://localhost:3001';

const nextConfig: NextConfig = {
  transpilePackages: ['@dealership/config', '@dealership/types'],
  experimental: {
    // Knowledge uploads go through the /api rewrite. Above the API's own 20 MB limit, so the
    // API answers an oversized file with 413 FILE_TOO_LARGE instead of the proxy cutting it off.
    proxyClientMaxBodySize: '25mb',
  },
  // The chat widget runs on dealership websites and loads its fonts and the vehicle photos from here.
  async headers() {
    const shared = [{ key: 'Access-Control-Allow-Origin', value: '*' }];
    return [
      { source: '/widget/:path*', headers: shared },
      { source: '/media/:path*', headers: shared },
    ];
  },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiUrl}/:path*` }];
  },
};

export default withNextIntl(nextConfig);
