import type { Metadata } from "next";
import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./globals.css";

export const metadata: Metadata = { title: { default: "DORMANTWALLET", template: "%s · DORMANTWALLET" }, description: "Global Blockchain Intelligence Platform", robots: { index: false, follow: false } };
/** Every page needs a session and its own nonce. */
export const dynamic = "force-dynamic";

export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
