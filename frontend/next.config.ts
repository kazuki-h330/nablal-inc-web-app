import type { NextConfig } from "next";

const isStaticExport = process.env.NEXT_OUTPUT === "export";
const isVercel = !!process.env.VERCEL;

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  devIndicators: false,
  ...(isStaticExport
    ? {
        output: "export" as const,
        trailingSlash: true,
        images: { unoptimized: true },
      }
    : isVercel
      ? {}
      : {
          async rewrites() {
            return [
              {
                source: "/api/:path*",
                destination: "http://127.0.0.1:8000/api/:path*",
              },
            ];
          },
        }),
};

export default nextConfig;
