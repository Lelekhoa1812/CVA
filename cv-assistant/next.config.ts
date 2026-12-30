import packageJson from "./package.json";
import type { NextConfig } from "next";

// Motivation vs Logic:
// Motivation: a deployment from the @cv-assistant scope may mount the app under a base path, so API routes must stay reachable.
// Logic: normalize the optional NEXT_PUBLIC_BASE_PATH, feed it to Next.js as the basePath, and keep the existing webpack tweaks intact.
function normalizeConfiguredBasePath(value?: string) {
  if (!value) return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  const trimmedTrailingSlash = trimmed.replace(/\/+$/, "");
  if (!trimmedTrailingSlash) return "";
  return trimmedTrailingSlash.startsWith("/") ? trimmedTrailingSlash : `/${trimmedTrailingSlash}`;
}

const configuredBasePath = normalizeConfiguredBasePath(process.env.NEXT_PUBLIC_BASE_PATH);

// Motivation vs Logic:
// Motivation: the app set no security headers, so it could be framed, MIME-sniffed and had no script policy.
// Logic: send a conservative set on every response. The CSP keeps 'unsafe-inline' for scripts and styles because Next.js
// inlines its bootstrap and the theme script without nonces; everything else is locked to the same origin. PDFs preview in
// same-origin or blob: frames. Development keeps the CSP off so hot reload (eval) keeps working.
const isProduction = process.env.NODE_ENV === "production";
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isProduction
    ? [
        { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        { key: "Content-Security-Policy", value: contentSecurityPolicy },
      ]
    : []),
];

// The script subsets, at the two weights the documents use (400 and 700, normal style). Each package's CSS lists the unicode-range of every
// subset, and the PDF code reads that CSS at run time, so the CSS travels with the woff2 files. Resume Lab and cover letters draw CJK and emoji
// only; Documents also draws Hebrew through Chromium. Arabic is not drawn anywhere yet, so its files are not traced.
const scriptFontFiles = (packages: string[]) =>
  packages.flatMap((pkg) => ["400", "700"].flatMap((weight) => [`./node_modules/@fontsource/${pkg}/${weight}.css`, `./node_modules/@fontsource/${pkg}/files/*-${weight}-normal*.woff2`]));
const pdfLibScriptFontFiles = scriptFontFiles(["noto-sans-jp", "noto-sans-sc", "noto-sans-kr", "noto-emoji"]);
const documentScriptFontFiles = scriptFontFiles(["noto-sans-jp", "noto-sans-sc", "noto-sans-kr", "noto-sans-hebrew", "noto-emoji"]);

// Documents prints with Chromium, embeds its own fonts and reads the finished PDF back. These files are opened by path at run time.
// The template families are traced whole. The Noto script packages are left out here and listed by weight above, because each one ships every
// weight and together they add tens of megabytes that nothing reads.
const templateFontPackages = Object.keys(packageJson.dependencies).filter((name) => name.startsWith("@fontsource/") && !name.startsWith("@fontsource/noto-"));

const documentFiles = [
  "./node_modules/@sparticuz/chromium/bin/**/*",
  ...templateFontPackages.flatMap((name) => [`./node_modules/${name}/files/*-normal.woff2`, `./node_modules/${name}/files/*-italic.woff2`]),
  "./public/fonts/NotoSans-*.ttf",
  "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
  "./node_modules/@napi-rs/canvas-linux-*/**/*",
  ...documentScriptFontFiles,
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async redirects() {
    return [{ source: "/control-room", destination: "/jobs", permanent: false }];
  },
  ...(configuredBasePath ? { basePath: configuredBasePath } : {}),
  serverExternalPackages: ["mongoose", "pdfjs-dist", "@napi-rs/canvas", "playwright-core", "@sparticuz/chromium", "css-tree"],
  outputFileTracingIncludes: {
    // The PDF routes read the bundled Noto Sans fonts at import time through process.cwd(), which file tracing cannot always follow.
    "/api/generate-resume": ["./public/fonts/NotoSans-*.ttf", ...pdfLibScriptFontFiles],
    "/api/generate/cover-letter/pdf": ["./public/fonts/NotoSans-*.ttf", ...pdfLibScriptFontFiles],
    "/api/ats-match": ["./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
    "/api/ocr": [
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
      "./node_modules/@napi-rs/canvas-linux-*/**/*",
    ],
    "/api/documents{,/**}": documentFiles,
    // The sweep finishes documents whose browser tab was closed, so it prints them too.
    "/api/cron/sweep": documentFiles,
  },
  webpack: (config) => {
    config.externals = [...(config.externals || []), "bcrypt"];
    return config;
  },
};

export default nextConfig;
