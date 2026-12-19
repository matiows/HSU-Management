/** @type {import('next').NextConfig} */
const nextConfig = {
  // Two root layouts and no shared one, so wrong addresses need src/app/global-not-found.tsx.
  experimental: { globalNotFound: true },
};

export default nextConfig;
