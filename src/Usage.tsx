import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RefreshCw } from "lucide-react";
import { useI18n } from "./i18n";
import { request } from "./api";
import {
  EmptyState,
  IconButton,
  QueryFeedback,
  integer,
  MetricCard,
} from "./components";
import { modesText, systems } from "./Telemetry";
import { OrgUsage } from "./OrgUsage";
import type { HeatmapJump, Project } from "./types";

type Bin = { kind: string; key: string; events: number; deviceDays: number };
type Summary = { from: string; to: string; bins: Bin[] };
function rate(n: number, total: number) {
  return total ? ((100 * n) / total).toFixed(1) + "%" : "—";
}
const labels: Record<string, string> = {
  "work-panel": "工作台",
  "browser-use": "浏览器操作",
  kanban: "看板",
  tunnel: "隧道",
  plugins: "插件",
  marketplace: "应用市场",
  "conversation-share": "对话分享",
  pet: "桌面宠物",
  startup: "启动",
  updates: "更新",
  identity: "身份认证",
  services: "服务",
  "agent-platform": "平台服务",
  "agent-webclient": "网页客户端",
  unknown: "未知模块",
  shell: "Shell",
  file: "文件",
  browser: "浏览器",
  mcp: "MCP",
  skill: "技能",
  "check-update": "检查更新",
  download: "下载",
  "apply-update": "应用更新",
};

export function Usage({
  id,
  admin = false,
  projects = [],
  initialOrgJump,
}: {
  id: string;
  admin?: boolean;
  projects?: Project[];
  initialOrgJump?: HeatmapJump;
}) {
  const { t, locale } = useI18n();
  const [section, setSection] = useState<"anonymous" | "department">(
    admin && initialOrgJump ? "department" : "anonymous",
  );
  const [days, setDays] = useState("30");
  const [mode, setMode] = useState("");
  const [os, setOS] = useState("");
  const [version, setVersion] = useState("");
  const [tab, setTab] = useState("Module adoption");
  const base = new URLSearchParams({
    days,
    ...(mode && { deploymentMode: mode }),
    ...(os && { os }),
  }).toString();
  const query = (v: string) => ({
    queryKey: ["usage", id, base, v],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      request<Summary>(
        "/admin/usage/summary?" +
          base +
          (v ? "&version=" + encodeURIComponent(v) : ""),
        "GET",
        undefined,
        id,
        signal,
      ),
  });
  const all = useQuery(query(""));
  const selected = useQuery(query(version));
  const q = version ? selected : all;
  const rows = q.data?.bins ?? [];
  const bins = (kind: string) => rows.filter((b) => b.kind === kind);
  const session = bins("session")[0];
  const total = session?.deviceDays ?? 0;
  const versions = all.data?.bins.filter((b) => b.kind === "version") ?? [];
  const counts = (kind: string, key: string) =>
    rows.find((b) => b.kind === kind && b.key === key)?.events ?? 0;
  const tools = bins("tool");
  const calls = tools.reduce((n, b) => n + b.events, 0);
  const successes = tools
    .filter((b) => b.key.endsWith(":ok"))
    .reduce((n, b) => n + b.events, 0);
  const series = Array.from({ length: Number(days) }, (_, i) => {
    const day = new Date(
      Date.parse(all.data?.from ?? "1970-01-01") + i * 86400000,
    )
      .toISOString()
      .slice(0, 10);
    const get = (data?: Summary) =>
      data?.bins.find((b) => b.kind === "day" && b.key === day)?.deviceDays ??
      0;
    return { day: day.slice(5), all: get(all.data), selected: get(q.data) };
  });
  const label = (key: string) =>
    locale === "zh-CN" ? (labels[key] ?? key) : key;
  const isTool = tab === "Tool outcomes";
  return (
    <>
      {admin && (
        <div className="actions usage-mode-switch" style={{ justifyContent: "flex-start" }}>
          <button
            aria-pressed={section === "anonymous"}
            onClick={() => setSection("anonymous")}
          >
            {t("Anonymous usage")}
          </button>
          <button
            aria-pressed={section === "department"}
            onClick={() => setSection("department")}
          >
            {t("Department usage")}
          </button>
        </div>
      )}
      {admin && section === "department" ? (
        <OrgUsage
          projects={projects}
          activeProjectId={id}
          initialJump={initialOrgJump}
        />
      ) : (
        <>
      <header className="telemetry-controls usage-filter">
        <div className="actions">
          <select
            value={days}
            aria-label={t("Period")}
            onChange={(e) => {
              setDays(e.target.value);
              setVersion("");
            }}
          >
            {[7, 30, 90, 180].map((n) => (
              <option key={n} value={n}>
                {t("Last " + n + " days")}
              </option>
            ))}
          </select>
          <select
            value={mode}
            aria-label={t("Deployment")}
            onChange={(e) => {
              setMode(e.target.value);
              setVersion("");
            }}
          >
            <option value="">{t("All deployments")}</option>
            {Object.entries(modesText).map(([k, v]) => (
              <option key={k} value={k}>
                {t(v)}
              </option>
            ))}
          </select>
          <select
            value={os}
            aria-label={t("Operating system")}
            onChange={(e) => {
              setOS(e.target.value);
              setVersion("");
            }}
          >
            <option value="">{t("All systems")}</option>
            {Object.entries(systems).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            value={version}
            aria-label={t("Version")}
            onChange={(e) => setVersion(e.target.value)}
          >
            <option value="">{t("All versions")}</option>
            {versions.map((v) => (
              <option key={v.key}>{v.key}</option>
            ))}
          </select>
        </div>
        <IconButton
          label={t("Refresh")}
          disabled={q.isFetching}
          onClick={() => {
            void all.refetch();
            if (version) void selected.refetch();
          }}
        >
          <RefreshCw size={16} />
        </IconButton>
      </header>
      <QueryFeedback query={q} />
      {q.data &&
        (!total ? (
          <section className="panel">
            <EmptyState title="No daily usage reports" />
          </section>
        ) : (
          <>
            <div className="usage-metrics">
              <MetricCard
                label={t("Installation days")}
                value={integer(total)}
              />
              <MetricCard
                label={t("Launches")}
                value={integer(session.events)}
              />
              <MetricCard label={t("Tool calls")} value={integer(calls)} />
              <MetricCard
                label={t("Success rate")}
                value={rate(successes, calls)}
              />
            </div>
            <section className="panel usage-trend">
              <header>
                <h3>{t("Daily reports")}</h3>
                {version && (
                  <div className="usage-legend">
                    <span>{t("All versions")}</span>
                    <span>{version}</span>
                  </div>
                )}
                <small>
                  {q.data.from} – {q.data.to} · UTC
                </small>
              </header>
              <ResponsiveContainer width="100%" height={142}>
                <AreaChart
                  data={series}
                  margin={{ top: 10, right: 18, bottom: 0, left: 0 }}
                >
                  <CartesianGrid
                    vertical={false}
                    stroke="var(--color-border-soft)"
                  />
                  <XAxis
                    dataKey="day"
                    minTickGap={26}
                    tick={{ fontSize: 11, fill: "var(--color-text-muted)" }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    width={42}
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "var(--color-text-muted)" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "var(--color-table)",
                      borderRadius: 8,
                      borderColor: "var(--color-border-control)",
                    }}
                  />
                  <Area
                    dataKey="all"
                    name={t("All versions")}
                    stroke="var(--color-primary)"
                    fill="var(--color-primary)"
                    fillOpacity={0.12}
                    isAnimationActive={false}
                  />
                  {version && (
                    <Area
                      dataKey="selected"
                      name={version}
                      stroke="var(--color-success)"
                      fill="var(--color-success)"
                      fillOpacity={0.15}
                      isAnimationActive={false}
                    />
                  )}
                </AreaChart>
              </ResponsiveContainer>
              <small>
                {t(
                  "One installation reporting on three days counts as three installation days.",
                )}
              </small>
            </section>
            <section className="panel list-panel usage-breakdown">
              <header className="telemetry-controls">
                <div className="actions">
                  {[
                    "Module adoption",
                    "Tool outcomes",
                    "Update funnel",
                    "Active time",
                    "App versions",
                    "Deployment",
                  ].map((k) => (
                    <button
                      key={k}
                      aria-pressed={k === tab}
                      onClick={() => setTab(k)}
                    >
                      {t(k)}
                    </button>
                  ))}
                </div>
              </header>
              {isTool || tab === "Update funnel" ? (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        {[
                          isTool ? "Tool" : "Stage",
                          "Succeeded",
                          "Failed",
                          "Success rate",
                          ...(isTool ? ["<1s", "1-5s", "5-30s", ">30s"] : []),
                        ].map((h) => (
                          <th key={h}>{t(h)}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(isTool
                        ? ["shell", "file", "browser", "mcp", "skill"]
                        : ["check-update", "download", "apply-update"]
                      ).map((k) => {
                        const kind = isTool ? "tool" : "funnel";
                        const ok = counts(kind, k + ":ok"),
                          fail = counts(kind, k + ":fail");
                        const latency = ["<1s", "1-5s", "5-30s", ">30s"].map(
                          (b) => counts("latency", k + ":" + b),
                        );
                        return (
                          <tr key={k}>
                            <td>{label(k)}</td>
                            <td>{integer(ok)}</td>
                            <td>{integer(fail)}</td>
                            <td>{rate(ok, ok + fail)}</td>
                            {isTool &&
                              latency.map((n, i) => (
                                <td key={i}>
                                  {latency.some(Boolean) ? integer(n) : "—"}
                                </td>
                              ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        {[
                          tab,
                          "Installation days",
                          tab === "Module adoption" ? "Adoption rate" : "Share",
                          ...(tab === "Active time"
                            ? []
                            : [
                                tab === "Module adoption" ? "Uses" : "Launches",
                              ]),
                        ].map((h) => (
                          <th key={h}>{t(h)}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {bins(
                        tab === "Module adoption"
                          ? "module"
                          : tab === "Active time"
                            ? "duration"
                            : tab === "Deployment"
                              ? "deployment_mode"
                              : "version",
                      ).map((row) => (
                        <tr key={row.key}>
                          <td>
                            {tab === "Deployment"
                              ? t(modesText[row.key])
                              : label(row.key)}
                          </td>
                          <td>{integer(row.deviceDays)}</td>
                          <td>
                            <div className="usage-share">
                              <span className="bar-track">
                                <span
                                  style={{ width: rate(row.deviceDays, total) }}
                                />
                              </span>
                              {rate(row.deviceDays, total)}
                            </div>
                          </td>
                          {tab !== "Active time" && (
                            <td>{integer(row.events)}</td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {tab === "Module adoption" && !bins("module").length && (
                    <EmptyState title="No data yet" />
                  )}
                </div>
              )}
            </section>
          </>
        ))}
        </>
      )}
    </>
  );
}
