import type { Metadata } from "next";

export const metadata: Metadata = { title: "How we score" };

export default function Method() {
  return (
    <>
      <div className="head">
        <div>
          <h1>How we score</h1>
          <p className="sub">Scores run 0–100, where 100 means no known risk, with absolute grades: A 90+, B 80s, C 70s, D 60s, F below 60.</p>
        </div>
      </div>
      <div className="grid two">
        <section className="panel">
          <div className="panel-h">
            <h2>Model score (this site)</h2>
            <span className="meta">method v2.0-model</span>
          </div>
          <div className="prose">
            <p>A model page can only judge what&apos;s true of every unit of that model, so it uses two of the four pillars.</p>
            <h3>Lifecycle</h3>
            <ul>
              <li>Out of support: 0</li>
              <li>Support ends within 12 months: 60</li>
              <li>Ends in 12–24 months: 80</li>
              <li>Supported for 2+ more years: 100</li>
              <li>No date on file: left out (not counted as good or bad)</li>
            </ul>
            <h3>Vulnerability</h3>
            <p>100 minus the worst advisory&apos;s points. Severity sets the base: Critical 80, High 60, Medium 35, Low 10. Exploitation adjusts it:</p>
            <ul>
              <li>On CISA&apos;s Known Exploited Vulnerabilities list: 100 points (vulnerability = 0)</li>
              <li>EPSS 10% or more: × 1.25</li>
              <li>EPSS under 1%: × 0.75</li>
            </ul>
            <p>Because we don&apos;t know any one device&apos;s firmware, every advisory counts as unpatched here. A device running the fixed firmware is not exposed.</p>
            <h3>Combining</h3>
            <p>
              Score = 0.45 × the weakest pillar + 0.55 × the weighted average. A model is only as safe as its worst gap, but failing one pillar shouldn&apos;t score the same as
              failing both.
            </p>
          </div>
        </section>
        <section className="panel">
          <div className="panel-h">
            <h2>Customer assessments</h2>
          </div>
          <div className="prose">
            <p>A customer assessment scores each real device on all four pillars:</p>
            <ul>
              <li>Lifecycle</li>
              <li>Vulnerability (against the device&apos;s actual firmware)</li>
              <li>Patch hygiene (firmware age)</li>
              <li>Configuration (from an on-site questionnaire)</li>
            </ul>
            <p>Devices are then rolled up into an account score, weighted toward MFPs and high-volume devices, with caps so one exploited or unsupported device can&apos;t hide behind a good average.</p>
            <p>Assessments are run by our team from the customer&apos;s device data. That data is processed in memory and never stored.</p>
          </div>
        </section>
      </div>
    </>
  );
}
