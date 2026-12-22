const REVALIDATE = 'public, max-age=0, must-revalidate';
const IMMUTABLE = 'public, max-age=31536000, immutable';

const cacheControl = (source, value) => ({
  source,
  headers: [{ key: 'Cache-Control', value }],
});

module.exports = {
  reactStrictMode: true,
  headers: async () => [
    cacheControl('/sw.js', REVALIDATE),
    cacheControl('/content/manifest.json', REVALIDATE),
    // File names carry a content hash (bundles) or a font version.
    cacheControl('/content/:file([^/]+\\.[0-9a-f]{16}\\.json)', IMMUTABLE),
    cacheControl('/fonts/:file([^/]+\\.woff2)', IMMUTABLE),
  ],
};
