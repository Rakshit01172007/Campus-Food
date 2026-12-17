import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Campus Food · Graphic Era, Dehradun",
  description: "An independent campus food ordering, mess membership and student program prototype."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
