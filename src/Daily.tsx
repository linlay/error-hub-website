import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ResponsiveContainer,
  CartesianGrid,
  AreaChart,
  Area,
  Tooltip,
  YAxis,
  XAxis,
} from "recharts";
import { RefreshCw } from "lucide-react";
import type { Day } from "./types";
import { useI18n } from "./i18n";
import { request } from "./api";
import { QueryFeedback, EmptyState, IconButton, integer } from "./components";
export function Daily({ id, client }: { id: string; client: boolean }) {
  const { t } = useI18n();
  const [mode, setMode] = useState("");
  const [days, setDays] = useState(30);
  const q = useQuery({
    queryKey: ["daily", id],
    queryFn: ({ signal }) =>
      request<Day[]>("/admin/stats/daily", "GET", undefined, id, signal),
  });
  const byDay = new Map(q.data?.map((d) => [d.day, d]));
  const now = Date.now();
  const series = Array.from({ length: days }, (_, i) => {
    const day = new Date(now - (days - 1 - i) * 86400000)
      .toISOString()
      .slice(0, 10);
    const d = byDay.get(day);
    if (!d || !client || !mode) return d ?? { day, total: 0, fatal: 0 };
    return mode === "authenticated"
      ? { day, total: d.authenticated, fatal: d.authenticatedFatal }
      : {
          day,
          total: d.total - d.authenticated,
          fatal: d.fatal - d.authenticatedFatal,
        };
  });
  const rows = series.filter((d) => d.total > 0).reverse();
  return (
    <section className="panel list-panel">
      <header>
        <div className="legend">
          <span>{t("Error events")}</span>
          <span>{t("Fatal events")}</span>
        </div>
        <div className="actions">
          {client && (
            <select
              value={mode}
              aria-label={t("All identities")}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="">{t("All identities")}</option>
              <option value="anonymous">{t("Anonymous")}</option>
              <option value="authenticated">{t("Authenticated")}</option>
            </select>
          )}
          <select
            aria-label={t("Daily trend")}
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            {[7, 30, 180].map((d) => (
              <option key={d} value={d}>
                {t("Last " + d + " days")}
              </option>
            ))}
          </select>
          <IconButton
            label={t("Refresh")}
            disabled={q.isFetching}
            onClick={() => q.refetch()}
          >
            <RefreshCw size={16} />
          </IconButton>
        </div>
      </header>
      <QueryFeedback query={q} />
      {q.data &&
        (rows.length ? (
          <>
            <div className="trend daily-trend">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={series}>
                  <CartesianGrid
                    vertical={false}
                    stroke="var(--color-border-control)"
                    strokeDasharray="4 4"
                  />
                  <XAxis
                    dataKey="day"
                    minTickGap={24}
                    tickFormatter={(s) => s.slice(5)}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    width={36}
                    allowDecimals={false}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip />
                  <Area
                    name={t("Error events")}
                    dataKey="total"
                    stroke="var(--color-primary)"
                    fill="var(--color-primary-soft)"
                    isAnimationActive={false}
                    strokeWidth={2}
                  />
                  <Area
                    name={t("Fatal events")}
                    dataKey="fatal"
                    stroke="var(--color-danger)"
                    fill="var(--color-danger)"
                    fillOpacity={0.12}
                    isAnimationActive={false}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t("UTC day")}</th>
                    <th className="numeric">{t("Error events")}</th>
                    <th className="numeric">{t("Fatal events")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((d) => (
                    <tr key={d.day}>
                      <td>{d.day}</td>
                      <td className="numeric">{integer(d.total)}</td>
                      <td className="numeric">{integer(d.fatal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <EmptyState title="No events yet" />
        ))}
    </section>
  );
}
