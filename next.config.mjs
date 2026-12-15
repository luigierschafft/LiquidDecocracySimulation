/** @type {import('next').NextConfig} */
const nextConfig = {
  // Mungo reads the Auroville knowledge base from knowledge/auroville at runtime
  experimental: {
    outputFileTracingIncludes: {
      '/api/topic-guide': ['./knowledge/auroville/**/*'],
      '/api/talk': ['./knowledge/auroville/**/*'],
      '/api/auroville-info': ['./knowledge/auroville/**/*'],
    },
  },
  async redirects() {
    return [
      {
        source: '/proposals',
        destination: '/topics',
        permanent: true,
      },
      {
        source: '/play',
        destination: '/playful',
        permanent: true,
      },
      {
        source: '/play/:path*',
        destination: '/playful/:path*',
        permanent: true,
      },
    ]
  },
};

export default nextConfig;
