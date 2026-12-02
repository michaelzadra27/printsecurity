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
            <span className="btn-o" title="Customer assessments: coming soon" style={{ cursor: "default", color: "var(--ink-3)" }}>
              Sign in
            </span>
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
