import type { Metadata } from "next";
import { Geist, Geist_Mono, Inter, Noto_Sans_Devanagari } from "next/font/google";
import "./globals.css";
import AppHeader from "@/components/AppHeader";
import { ThemeProvider } from "@/lib/ThemeProvider";
import { AuthProvider } from "@/lib/useAuth";
import { NotificationProvider } from "@/lib/NotificationContext";
import { QueryProvider } from "@/lib/query-provider";
import NotificationWatcher from "@/components/NotificationWatcher";
import MobileBottomNav from "@/components/mobile/MobileBottomNav";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/* Official ARTHAVED NEPSE fonts (§10): Inter for English, Noto Sans
   Devanagari for Nepali. Fallback chain lives in globals.css. */
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const notoSansDevanagari = Noto_Sans_Devanagari({
  variable: "--font-noto-sans-devanagari",
  subsets: ["devanagari"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://axtionnepse.vercel.app"),
  title: "ARTHAVED NEPSE — Professional NEPSE Analytics",
  description:
    "Live Nepal Stock Exchange market watch, floorsheet, charts and portfolio tracking.",
  openGraph: {
    title: "ARTHAVED NEPSE",
    description:
      "Live Nepal Stock Exchange market watch, floorsheet, charts and portfolio tracking.",
    url: "https://axtionnepse.vercel.app",
    siteName: "ARTHAVED NEPSE",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "ARTHAVED NEPSE",
    description:
      "Live Nepal Stock Exchange market watch, floorsheet, charts and portfolio tracking.",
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
      className={`${geistSans.variable} ${geistMono.variable} ${inter.variable} ${notoSansDevanagari.variable} h-full antialiased`}
    >
      <head>
        <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/css/all.min.css" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600;700&family=Space+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body className="min-h-full flex flex-col bg-background">
        <QueryProvider>
        <ThemeProvider>
          <AuthProvider>
            <NotificationProvider>
              <NotificationWatcher />
              <AppHeader />
              <main className="w-full flex-1 px-3 pt-2 pb-3 sm:px-4 sm:pt-3 sm:pb-4">{children}</main>
              <MobileBottomNav />
            </NotificationProvider>
          </AuthProvider>
        </ThemeProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
