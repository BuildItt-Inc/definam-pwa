/** @type {import('next').NextConfig} */
const baseConfig = {
  reactStrictMode: true,
  async redirects() {
    return [
      {
        source: '/mobile',
        destination: '/join',
        permanent: true,
      },
      {
        source: '/mobile/code',
        destination: '/join',
        permanent: true,
      },
    ];
  },
};

let nextConfig = baseConfig;

try {
  const pwaFactory = require('next-pwa');
  // next-pwa v5: factory takes PWA options and returns a HOC
  const withPWA =
    typeof pwaFactory === 'function'
      ? pwaFactory
      : pwaFactory && typeof pwaFactory.default === 'function'
        ? pwaFactory.default
        : null;

  if (withPWA) {
    nextConfig = withPWA({
      dest: 'public',
      disable: process.env.NODE_ENV === 'development',
      register: true,
      skipWaiting: true,
      cacheStartUrl: false,
      dynamicStartUrl: false,
      importScripts: ['/firebase-messaging-sw.js'],
      // Next.js 15 emits internal manifests (e.g. app-build-manifest.json) and
      // route-group chunks that 404 if precached by Workbox, aborting SW install.
      // Runtime caching handles /_next/static/* safely without failing install.
      buildExcludes: [() => true],
    })(baseConfig);
  }
} catch (e) {
  // next-pwa not available — fall back to plain config
}

module.exports = nextConfig;
