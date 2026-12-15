import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";

const sans = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-plex" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-plex-mono" });

export const metadata: Metadata = { title: { default: "DORMANTWALLET", template: "%s · DORMANTWALLET" }, description: "Global Blockchain Intelligence Platform", robots: { index: false, follow: false } };
/** Every page needs a session and its own nonce. */
export const dynamic = "force-dynamic";

export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${sans.variable} ${mono.variable}`}><body>{children}</body></html>;
}
