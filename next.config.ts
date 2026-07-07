import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingExcludes: {
    "/*": [
      "./AGENTS.md",
      "./*.dmg",
      "./*.zip",
      "./README.md",
      "./app/**/*",
      "./components/**/*",
      "./components.json",
      "./dist/**/*",
      "./electron/**/*",
      "./eslint.config.mjs",
      "./next.config.ts",
      "./package-lock.json",
      "./postcss.config.mjs",
      "./scripts/**/*",
      "./tsconfig.json",
      "./tsconfig.tsbuildinfo",
      "./types/**/*",
    ],
  },
}

export default nextConfig
