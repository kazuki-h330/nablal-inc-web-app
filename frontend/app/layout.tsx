import type { Metadata } from "next";
import { Noto_Sans_JP } from "next/font/google";

import "./globals.css";

const notoSansJP = Noto_Sans_JP({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-noto-sans-jp",
});

export const metadata: Metadata = {
  title: "Phase1 管理システム | Nablal",
  description: "見積・受注・納品・請求を管理する業務システム",
  applicationName: "Phase1 管理システム",
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/icon-192.jpg", type: "image/jpeg", sizes: "192x192" },
    ],
    apple: [{ url: "/apple-touch-icon.jpg", sizes: "180x180" }],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja" className={notoSansJP.variable}>
      <body>{children}</body>
    </html>
  );
}

