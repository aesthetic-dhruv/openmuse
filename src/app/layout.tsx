import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "OpenMuse",
  description:
    "Early-stage open-source AI companion UI prototype with experimental OpenClaw, Orgo, ElevenLabs, Composio, and AgentMail wiring.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable} dark`}>
      <body className="bg-[#181819] text-white antialiased selection:bg-[#4591F7]/30 selection:text-white">
        {children}
      </body>
    </html>
  );
}
