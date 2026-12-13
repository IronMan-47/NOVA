import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { siteConfig } from "@/lib/config";
import { ThemeProvider } from "@/components/ThemeProvider";
import { SitePreloader } from "@/components/SitePreloader";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";

const inter = Inter({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteConfig.siteUrl),
  title: {
    default: "N.O.V.A — Neural Orchestration and Virtual Assistant (v2.0)",
    template: "%s | N.O.V.A",
  },
  description: siteConfig.description,
  keywords: [
    "N.O.V.A",
    "Neural Orchestration and Virtual Assistant",
    "AI desktop assistant",
    "Windows AI assistant",
    "local AI",
    "Ollama",
    "Qwen3.5",
    "Qwen3-VL",
    "faster-whisper",
    "Piper TTS",
    "desktop perception",
  ],
  openGraph: {
    type: "website",
    locale: "en_US",
    url: siteConfig.siteUrl,
    siteName: "N.O.V.A",
    title: "N.O.V.A v2.0 — Intelligence at the speed of thought.",
    description: siteConfig.description,
  },
  twitter: {
    card: "summary_large_image",
    title: "N.O.V.A v2.0 — Local-First AI Desktop Assistant for Windows",
    description: siteConfig.description,
  },
  robots: {
    index: true,
    follow: true,
  },
};

const THEME_INIT_SCRIPT = `
(function() {
  try {
    var t = localStorage.getItem('nova-theme');
    var root = document.documentElement;
    if (t === 'light') {
      root.classList.remove('dark');
      root.classList.add('light');
      root.style.colorScheme = 'light';
    } else {
      root.classList.remove('light');
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    }
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable} dark`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="relative flex min-h-screen flex-col bg-[var(--nova-bg)] text-[var(--nova-text)] antialiased transition-colors duration-300">
        <ThemeProvider>
          {/* Fixed SVG FractalNoise Grain Overlay (15% opacity over dark surfaces) */}
          <svg
            aria-hidden="true"
            className="nova-grain-overlay pointer-events-none fixed inset-0 z-40 h-full w-full"
          >
            <filter id="nova-grain-filter">
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.8"
                numOctaves="4"
                stitchTiles="stitch"
              />
            </filter>
            <rect width="100%" height="100%" filter="url(#nova-grain-filter)" />
          </svg>

          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[100] focus:rounded-full focus:bg-[#34D399] focus:px-4 focus:py-2 focus:text-xs focus:font-bold focus:text-black"
          >
            Skip to main content
          </a>
          <SitePreloader />
          <Navbar />
          <main id="main-content" className="relative z-10 flex-1">
            {children}
          </main>
          <Footer />
        </ThemeProvider>
      </body>
    </html>
  );
}
