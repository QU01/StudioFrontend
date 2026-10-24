import type { Metadata } from "next";
import { Orbitron, Inter, JetBrains_Mono } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";
import { AuthProvider } from "@/components/auth/AuthContext";
import { DemoMode } from "@/components/demo/DemoMode";
import { LocaleProvider } from "@/lib/i18n";

const orbitron = Orbitron({
  weight: ["500", "600", "700", "800"],
  subsets: ["latin"],
  variable: "--font-orbitron",
});

const inter = Inter({
  weight: ["300", "400", "500", "600", "700"],
  subsets: ["latin"],
  variable: "--font-inter",
});

const jetbrainsMono = JetBrains_Mono({
  weight: ["400", "500"],
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
});

export const metadata: Metadata = {
  title: "Quasar Studio",
  description: "No-Code ML & Deep Learning Platform",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
      className={`${orbitron.variable} ${inter.variable} ${jetbrainsMono.variable} dark antialiased`}
    >
      <body className={`h-screen overflow-hidden ${inter.className} bg-[#181D23] text-[#F5F7FA]`}>
        {/* Arrastre de la ventana sin barra nativa (Electron/Windows); 0px en navegador. */}
        <div className="app-titlebar-drag" aria-hidden="true" />
        <AuthProvider>
          <LocaleProvider defaultLocale="es">
            <DemoMode>
              {children}
              <Toaster theme="dark" position="bottom-right" richColors />
            </DemoMode>
          </LocaleProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
