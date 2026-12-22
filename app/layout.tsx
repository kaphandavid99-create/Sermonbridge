import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "./globals.css";
import { ProjectorDisplayManager } from "./components/projector-display-manager";
import { PwaServiceWorkerRegistration } from "./components/pwa-service-worker-registration";
import { projectorFontVariables } from "./projector-fonts";

export const metadata: Metadata = {
  title: "Sermon Bridge",
  description: "Bilingual sermon translation and scripture projection",
  applicationName: "Sermon Bridge",
  icons: {
    apple: "/apple-touch-icon.png",
  },
  appleWebApp: {
    capable: true,
    title: "Sermon Bridge",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`h-full ${projectorFontVariables}`} suppressHydrationWarning>
      <body className="min-h-full">
        <Script id="sermonbridge-theme-init" strategy="beforeInteractive">
          {`try {
            const savedTheme = localStorage.getItem("sermonbridge-color-theme");
            document.documentElement.dataset.theme = savedTheme === "light" || savedTheme === "dark"
              ? savedTheme
              : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
          } catch {
            document.documentElement.dataset.theme = "light";
          }`}
        </Script>
        <ProjectorDisplayManager />
        <PwaServiceWorkerRegistration />
        {children}
      </body>
    </html>
  );
}
