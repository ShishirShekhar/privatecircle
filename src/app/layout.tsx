import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PrivateCircle — private group conversations",
  description: "A private group chat with end-to-end encrypted conversations and group-specific daily access.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
