import type { Metadata } from "next";
import { Geist_Mono, Poppins, Rubik } from "next/font/google";
import "./globals.css";

/** Body and interface text: a variable font, every weight in one file. */
const rubik = Rubik({
  variable: "--font-rubik",
  subsets: ["latin"],
});

/** Headings, the landing title and the loading screen (globals.css --font-display). */
const poppins = Poppins({
  variable: "--font-poppins",
  weight: ["500", "600", "700"],
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "JobMe — Adaptive Mock Interview Room",
  description:
    "A voice mock interview where the recruiter actually listens. Every follow-up targets the weakest part of your last answer.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${rubik.variable} ${poppins.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
