import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: { unoptimized: true },
  ...(process.env.CAMPUS_TEST_BUILD === "true" ? { distDir: ".next-campus-test", typescript: { tsconfigPath: "tsconfig.test.json" } } : {})
};

export default nextConfig;
