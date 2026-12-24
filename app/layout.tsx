import { BrowserNotice } from "@/components/BrowserGuide";
import { memberRelease } from "@/lib/genesisRelease";
import { leagueOrigin } from "@/lib/leagueShare";
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import "@/components/schools.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  themeColor: "#0b0b0e",
  viewportFit: "cover",
};
export const metadata: Metadata = {
  metadataBase: new URL(leagueOrigin),
  title: "Genesis Dynasty",
  applicationName: "Genesis",
  appleWebApp: { capable: true, title: "Genesis", statusBarStyle: "black" },
  description: "Your Genesis Dynasty team, schedule and league updates.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {memberRelease() && <BrowserNotice />}
        {children}
      </body>
    </html>
  );
}
