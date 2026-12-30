// The image's version as Next's deployment ID (nextjs/Dockerfile), which may
// only have letters, digits, hyphens and underscores: v0.0.30 → v0-0-30
const deploymentVersion = process.env.DEPLOYMENT_VERSION?.replace(/[^A-Za-z0-9_-]/g, "-");

module.exports = {
  output: "standalone",
  // Reads its data files from its own folder, so it isn't bundled
  serverExternalPackages: ["pdfkit"],
  // The invoice PDF's fonts and logo (utilities/invoicePdf.ts), read at run time
  outputFileTracingIncludes: { "/*": ["./assets/invoice/**"] },
  // Inlined at build time for the footer; empty in local builds
  env: {
    APP_VERSION: process.env.DEPLOYMENT_VERSION || "",
    APP_COMMIT: (process.env.GIT_SHA || "").slice(0, 7),
  },
  deploymentId: deploymentVersion || undefined,
  allowedDevOrigins: ["10.10.0.*"],
  // Pin the project root to nextjs/ so a lockfile in a parent directory
  // (the repo root, or the main checkout above a .claude/worktrees/* tree)
  // is not picked as the workspace root.
  outputFileTracingRoot: __dirname,
  turbopack: { root: __dirname },
  // No "X-Powered-By: Next.js"
  poweredByHeader: false,
  // 50 for the photos behind dark overlays (components/backdrop.tsx), 75 for
  // the rest. Only listed qualities are served.
  images: { qualities: [50, 75] },
  async redirects() {
    return [
      // The aircraft's log was called Lentopäiväkirja until 12/2026
      {
        source: "/jasenalue/lentopaivakirja/:path*",
        destination: "/jasenalue/matkapaivakirja/:path*",
        permanent: true,
      },
      // The login was a page of its own until 12/2026; ?paluu= comes along
      { source: "/auth/kirjaudu", destination: "/", permanent: false },
    ];
  },
  // Basic protection on every page: no framing by other sites (clickjacking),
  // no content-type guessing, no full URLs sent to other sites (a password
  // reset link carries its token in the URL), and HTTPS only for a year once a
  // browser has seen the site (browsers ignore it over plain HTTP, as in dev)
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
    ];
  },
};
