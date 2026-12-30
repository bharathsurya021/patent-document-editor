import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // A longer body is cut off without an error. Above the 50 MB that the routes accept, so they answer instead.
  experimental: { proxyClientMaxBodySize: '60mb' },
  turbopack: { root: __dirname },
};

export default nextConfig;
