import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { NavClient } from "./nav-client";

export const metadata: Metadata = {
  title: { default: "Print Security", template: "%s · Print Security" },
  description: "Security advisories, vulnerabilities and end-of-support status for printers and MFPs, updated daily.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="top">
          <div className="top-in">
            <Link href="/" className="brand">
              Print Security
            </Link>
            <Link href="/report" className="btn-o">
              Customer report
            </Link>
            <NavClient />
          </div>
        </header>
        <main>{children}</main>
        <footer>
          Sources: manufacturers, the CVE Program, JPCERT/CC (JVN), CISA and FIRST. Confirm the fix on the vendor&apos;s own notice before acting. · 2027 Security Initiative
        </footer>
      </body>
    </html>
  );
}
