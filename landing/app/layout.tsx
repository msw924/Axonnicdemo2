import type { Metadata } from "next";
import { Geist, Geist_Mono, Fraunces } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  style: ["normal", "italic"],
  weight: "variable",
  axes: ["opsz"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://axonnic.com"),
  title: "Axonnic — Muscle-computer interface. < 20ms.",
  description:
    "Turn forearm muscle signals into keyboard input, game control, or prosthetic commands in under 20ms — on-device, no cloud. SDK and dev kits for early access builders.",
  openGraph: {
    title: "Axonnic — Muscle-computer interface. < 20ms.",
    description:
      "Real-time forearm EMG → keyboard, game controller, prosthetic commands. On-device AI. No cloud required.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Axonnic — Muscle-computer interface. < 20ms.",
    description:
      "Real-time forearm EMG → keyboard, game controller, prosthetic commands. On-device AI. No cloud required.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${fraunces.variable} antialiased`}
    >
      <body className="min-h-screen flex flex-col bg-background text-foreground">
        {children}
      </body>
    </html>
  );
}
