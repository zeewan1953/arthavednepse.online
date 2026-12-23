import type { Metadata } from "next";
import Script from "next/script";
import { Geist, Geist_Mono, Inter } from "next/font/google";
import "./globals.css";
import AppShell from "@/components/AppShell";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import WebVitalsReporter from "@/components/WebVitalsReporter";
import { ThemeProvider } from "@/lib/ThemeProvider";
import { AuthProvider } from "@/lib/useAuth";
import { NotificationProvider } from "@/lib/NotificationContext";
import { QueryProvider } from "@/lib/query-provider";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/* Official ARTHAVED NEPSE fonts (§10): Inter for English, Noto Sans
   Devanagari for Nepali (loaded via Google Fonts <link> in <head> to avoid a
   Turbopack next/font/google resolution bug). Fallback chain lives in globals.css. */
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://arthavednepse.online"),
  title: "ARTHAVED NEPSE — Professional NEPSE Analytics",
  description:
    "Live ARTHAVED NEPSE market watch, floorsheet, charts and portfolio tracking.",
  manifest: "/manifest.json",
  openGraph: {
    title: "ARTHAVED NEPSE",
    description:
      "Live ARTHAVED NEPSE market watch, floorsheet, charts and portfolio tracking.",
    url: "https://arthavednepse.online",
    siteName: "ARTHAVED NEPSE",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "ARTHAVED NEPSE",
    description:
      "Live ARTHAVED NEPSE market watch, floorsheet, charts and portfolio tracking.",
  },
  icons: {
    icon: [
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-64.png", sizes: "64x64", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: "/favicon-32.png",
    apple: "/apple-touch-icon-180.png",
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${inter.variable} h-full antialiased`}
    >
      <head>
        <Script
          id="dari-sir-theme-init"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('dari-sir-theme')==='dark')document.documentElement.classList.add('dark');}catch(e){}" }}
        />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://cdnjs.cloudflare.com" crossOrigin="anonymous" />
        {/* One stylesheet request for every web font (same families and weights). */}
        <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600;700&family=Space+Grotesk:wght@400;500;600;700&family=Noto+Sans+Devanagari:wght@400;500;600;700&display=swap" rel="stylesheet" />
        <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/css/all.min.css" />
        <link rel="manifest" href="/manifest.json" />
      </head>
      <body className="min-h-full flex flex-col bg-background">
        {/* Registered once, on every page, so the static-asset cache and the
            offline shell work from the very first visit (API data is never
            cached by the worker). */}
        <ServiceWorkerRegister />
        <WebVitalsReporter />
        <QueryProvider>
        <ThemeProvider>
          <AuthProvider>
            <NotificationProvider>
              <AppShell>{children}</AppShell>
            </NotificationProvider>
          </AuthProvider>
        </ThemeProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
