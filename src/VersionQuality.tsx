import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { request } from "./api";
import { useI18n } from "./i18n";
import {
  EmptyState,
  IconButton,
  MetricCard,
  QueryFeedback,
  SearchField,
  integer,
  useDebouncedValue,
} from "./components";
import type { Project } from "./types";

type VersionQualityRow = {
  version: string;
  activeInstallations: number;
  events: number;
  affectedInstallations: number;
  startupAttempts: number | null;
  startupReady: number | null;
  hasProfileData: boolean;
  hasErrorData: boolean;
  hasStartupData: boolean;
};

type VersionQualityResponse = {
  period: {
    days: number;
    from: string;
    to: string;
    fromMs: number;
    toMs: number;
    startupFrom: string;
    startupTo: string;
    activeInstallationsSince: string;
    activeInstallationsIncomplete: boolean;
    errorTruncated: boolean;
    errorEarliestAt: number | null;
    errorRetainedEvents: number;
  };
  totals: {
    activeInstallations: number;
    events: number;
    affectedInstallations: number;
    startupAttempts: number | null;
    startupReady: number | null;
  };
  items: VersionQualityRow[];
};

function formatStartupRate(ready: number | null, attempts: number | null) {
  if (ready == null || attempts == null || attempts <= 0) return "—";
  return ((100 * ready) / attempts).toFixed(1) + "%";
}

function startupPct(ready: number | null, attempts: number | null) {
  if (ready == null || attempts == null || attempts <= 0) return null;
  return Math.max(0, Math.min(100, (100 * ready) / attempts));
}

export function VersionQuality({
  project,
  initialVersion,
  onOpenIssues,
  onOpenLatestDevices,
}: {
  project: Project;
  initialVersion?: string;
  onOpenIssues: (opts: { version: string; fromMs: number; toMs: number }) => void;
  onOpenLatestDevices: (opts: { projectId: string; version: string }) => void;
}) {
  const { t, locale } = useI18n();
  const [days, setDays] = useState("7");
  const [versionInput, setVersionInput] = useState(initialVersion ?? "");
  const versionFilter = useDebouncedValue(versionInput.trim());

  const params = new URLSearchParams({ days });
  const query = useQuery({
    queryKey: ["version-quality", project.id, days],
    queryFn: ({ signal }) =>
      request<VersionQualityResponse>(
        "/admin/versions/quality?" + params.toString(),
        "GET",
        undefined,
        project.id,
        signal,
      ),
  });

  const data = query.data;
  const rows = (data?.items ?? []).filter(
    (r) =>
      !versionFilter ||
      r.version.toLowerCase().includes(versionFilter.toLowerCase()),
  );

  return (
    <section className="version-quality-view">
      <header className="panel telemetry-controls">
        <div className="actions">
          <select
            aria-label={t("Period")}
            value={days}
            onChange={(e) => setDays(e.target.value)}
          >
            <option value="7">{t("Last 7 days")}</option>
            <option value="30">{t("Last 30 days")}</option>
          </select>
          <SearchField
            label={t("Filter versions")}
            placeholder={t("Filter versions")}
            value={versionInput}
            onChange={setVersionInput}
          />
        </div>
        <IconButton
          label={t("Refresh")}
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw size={16} />
        </IconButton>
      </header>

      <QueryFeedback query={query} />

      {data && (
        <>
          <div className="usage-metrics">
            <MetricCard
              label={t("Active installations")}
              value={integer(data.totals.activeInstallations)}
            />
            <MetricCard
              label={t("Error events")}
              value={integer(data.totals.events)}
            />
            <MetricCard
              label={t("Affected installations")}
              value={integer(data.totals.affectedInstallations)}
            />
            <MetricCard
              label={t("Startup success rate")}
              value={formatStartupRate(
                data.totals.startupReady,
                data.totals.startupAttempts,
              )}
            />
          </div>

          <section className="panel quality-coverage">
            <div className="coverage-row">
              <span>
                {t("Profiles & errors")}:{" "}
                <b>
                  {data.period.from} – {data.period.to} UTC
                </b>
              </span>
              <span>
                {t("Reported startup samples")}:{" "}
                <b>
                  {data.period.startupFrom} – {data.period.startupTo} UTC
                </b>
              </span>
            </div>
            <div className="coverage-notes">
              {data.period.activeInstallationsIncomplete && (
                <span className="pill Open">
                  {t("Version history incomplete before {date}", {
                    date: data.period.activeInstallationsSince,
                  })}
                </span>
              )}
              {data.period.errorTruncated && (
                <span className="pill Open">
                  {t("Based on retained events (30 days / 50,000 cap)")}
                  {data.period.errorEarliestAt
                    ? " · " +
                      t("Earliest retained") +
                      ": " +
                      new Date(data.period.errorEarliestAt).toLocaleString(locale)
                    : ""}
                </span>
              )}
              <small>
                {t(
                  "Device error rate is intentionally omitted because profile and error retention and consent scopes differ.",
                )}
              </small>
            </div>
          </section>

          <section className="panel list-panel">
            {rows.length === 0 ? (
              <EmptyState title="No version quality data in this period" />
            ) : (
              <div className="table-wrap">
                <table className="quality-table">
                  <thead>
                    <tr>
                      <th>{t("Version")}</th>
                      <th className="numeric">{t("Active installations")}</th>
                      <th className="numeric">{t("Error events")}</th>
                      <th className="numeric">{t("Affected installations")}</th>
                      <th>{t("Startup success rate")}</th>
                      <th className="numeric">{t("Ready / Attempts")}</th>
                      <th>{t("Latest profiles")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const pct = startupPct(row.startupReady, row.startupAttempts);
                      return (
                        <tr key={row.version}>
                          <td>
                            <strong>{row.version}</strong>
                            {!row.hasProfileData && (
                              <div className="muted-cell">
                                {t("No profile reports")}
                              </div>
                            )}
                          </td>
                          <td className="numeric">
                            {integer(row.activeInstallations)}
                          </td>
                          <td className="numeric">
                            {row.events > 0 ? (
                              <button
                                className="link-button"
                                onClick={() =>
                                  onOpenIssues({
                                    version: row.version,
                                    fromMs: data.period.fromMs,
                                    toMs: data.period.toMs,
                                  })
                                }
                              >
                                {integer(row.events)}
                                <ArrowUpRight size={13} />
                              </button>
                            ) : (
                              "0"
                            )}
                          </td>
                          <td className="numeric">
                            {row.affectedInstallations > 0 ? (
                              <button
                                className="link-button"
                                onClick={() =>
                                  onOpenIssues({
                                    version: row.version,
                                    fromMs: data.period.fromMs,
                                    toMs: data.period.toMs,
                                  })
                                }
                              >
                                {integer(row.affectedInstallations)}
                                <ArrowUpRight size={13} />
                              </button>
                            ) : (
                              "0"
                            )}
                          </td>
                          <td>
                            {pct == null ? (
                              <span className="muted-cell">—</span>
                            ) : (
                              <div className="usage-share">
                                <span className="bar-track">
                                  <span style={{ width: pct + "%" }} />
                                </span>
                                <b>{pct.toFixed(1)}%</b>
                              </div>
                            )}
                          </td>
                          <td className="numeric">
                            {row.startupAttempts != null && row.startupReady != null
                              ? `${integer(row.startupReady)} / ${integer(row.startupAttempts)}`
                              : "—"}
                          </td>
                          <td>
                            <button
                              onClick={() =>
                                onOpenLatestDevices({
                                  projectId: project.id,
                                  version: row.version,
                                })
                              }
                            >
                              {t("Latest profiles")}
                              <ArrowUpRight size={14} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </section>
  );
}
