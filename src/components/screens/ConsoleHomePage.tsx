import React from 'react';
import {ConsoleLayout} from '../console/ConsoleLayout';
import {OwnerAnalyticsDashboard} from '../console/OwnerAnalyticsDashboard';

export const ConsoleHomePage: React.FC = () => {
  return (
    <ConsoleLayout
      activeNav="home"
      title="Console Home"
      subtitle="Live operations queues for guides & astrologers."
      omitHeaderForOwner
      fullWidthForOwner
    >
      {({counts, refreshCounts, isOwnerOrAdmin, getIdToken}) =>
        isOwnerOrAdmin ? (
          <OwnerAnalyticsDashboard getIdToken={getIdToken} />
        ) : (
        <div className="space-y-8">
          {/* Action Queues */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#5C5348]">
                Needs attention
              </h2>
              <button
                type="button"
                onClick={() => void refreshCounts()}
                className="text-xs font-semibold text-[#7A5119] hover:underline cursor-pointer"
              >
                Refresh counts
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <a
                href="/console/review"
                className="bg-white border border-[#E5DCCB] hover:border-[#8F5B18] rounded-2xl p-5 transition-colors block"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-semibold text-[#3F3932]">Review queue</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-semibold tabular-nums ${
                      counts.inReviewPacks > 0
                        ? 'bg-[#8F5B18] text-white'
                        : 'bg-[#F0EAE0] text-[#3F3932]'
                    }`}
                  >
                    {counts.inReviewPacks} in review
                  </span>
                </div>
                <p className="text-3xl font-semibold tabular-nums text-[#1B1917]">
                  {counts.inReviewPacks}
                </p>
                <p className="text-xs text-[#5C5348] mt-1">
                  Disha plans waiting for guide approval or edits
                </p>
              </a>

              <a
                href="/console/calls"
                className="bg-white border border-[#E5DCCB] hover:border-[#8F5B18] rounded-2xl p-5 transition-colors block"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-semibold text-[#3F3932]">Calls</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-semibold tabular-nums ${
                      counts.callsNeedingScheduling > 0
                        ? 'bg-[#8F5B18] text-white'
                        : 'bg-[#F0EAE0] text-[#3F3932]'
                    }`}
                  >
                    {counts.callsNeedingScheduling} to schedule
                  </span>
                </div>
                <p className="text-3xl font-semibold tabular-nums text-[#1B1917]">
                  {counts.callsNeedingScheduling}
                </p>
                <p className="text-xs text-[#5C5348] mt-1">
                  Guide call requests needing a confirmed IST time & Meet link (Push alerts)
                </p>
              </a>
            </div>
          </section>

          {/* Tools & Operations */}
          <section>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#5C5348] mb-3">
              Tools & workspace
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <a
                href="/console/insights"
                className="bg-white border border-[#E5DCCB] hover:border-[#1B1917] rounded-2xl p-5 transition-colors block"
              >
                <h3 className="text-base font-semibold text-[#1B1917]">Testing Insights</h3>
                <p className="text-xs text-[#5C5348] mt-1">
                  Filterable funnel, Reality Scores, Disha engagement, decision usefulness, AI cost, and anonymised feedback themes.
                </p>
              </a>

              <a
                href="/console/testers"
                className="bg-white border border-[#E5DCCB] hover:border-[#1B1917] rounded-2xl p-5 transition-colors block"
              >
                <h3 className="text-base font-semibold text-[#1B1917]">Beta testers (beta-1)</h3>
                <p className="text-xs text-[#5C5348] mt-1">
                  Track every tester’s onboarding, intake, section ratings, asks, streak, and export CSVs.
                </p>
              </a>

              <a
                href="/console/clients"
                className="bg-white border border-[#E5DCCB] hover:border-[#1B1917] rounded-2xl p-5 transition-colors block"
              >
                <h3 className="text-base font-semibold text-[#1B1917]">Clients</h3>
                <p className="text-xs text-[#5C5348] mt-1">
                  Search members by name or phone, view Disha plans, calls, asks, moods, and private guide notes.
                </p>
              </a>

              <a
                href="/console/safety"
                className="bg-white border border-[#E5DCCB] hover:border-[#1B1917] rounded-2xl p-5 transition-colors block"
              >
                <h3 className="text-base font-semibold text-[#1B1917]">Safety lab</h3>
                <p className="text-xs text-[#5C5348] mt-1">
                  Run the fixed 30-case suite against the real Ask classifier and safety scanner (zero paid LLM calls).
                </p>
              </a>

              <a
                href="/console/dashboard"
                className="bg-white border border-[#E5DCCB] hover:border-[#1B1917] rounded-2xl p-5 transition-colors block"
              >
                <h3 className="text-base font-semibold text-[#1B1917]">Dashboard</h3>
                <p className="text-xs text-[#5C5348] mt-1">
                  IST Today &amp; Last 7 Days metrics across signups, summaries, streaks, asks, plans, reviews, calls, and fit feedback.
                </p>
              </a>

              <a
                href="/admin/content"
                className="bg-white border border-[#E5DCCB] hover:border-[#1B1917] rounded-2xl p-5 transition-colors block"
              >
                <h3 className="text-base font-semibold text-[#1B1917]">Content store</h3>
                <p className="text-xs text-[#5C5348] mt-1">
                  Edit pillars, playbooks, daily notes, fit lines, ratings rules, Ask chips, reflection cards, and helpful resources.
                </p>
              </a>
            </div>
          </section>
        </div>
        )
      }
    </ConsoleLayout>
  );
};
