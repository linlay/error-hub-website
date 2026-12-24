import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw, RotateCcw } from "lucide-react";
import { request } from "./api";
import { useI18n } from "./i18n";
import {
  EmptyState,
  IconButton,
  QueryFeedback,
  SearchField,
  integer,
  useDebouncedValue,
} from "./components";
import { systems } from "./Telemetry";
import type { HeatmapJump, Project } from "./types";

type Measure = "uses" | "users" | "activeDays" | "adoptionRate";

type FeatureCell = {
  feature: string;
  uses: number;
  users: number;
  activeDays: number;
  coveredUsers: number;
  rosterUsers: number;
  partial: boolean;
  hasData: boolean;
  adoptionRate: number | null;
};

type DepartmentUsageRow = {
  departmentId: string;
  parentId: string;
  departmentName: string;
  unknown?: boolean;
  rosterUsers: number;
  reportedUsers: number;
  cells: FeatureCell[];
};

type MatrixResponse = {
  from: string;
  to: string;
  days: number;
  features: string[];
  rows: DepartmentUsageRow[];
  facets: {
    osVersions: { key: string; value: string; devices: number }[];
    desktopVersions: string[];
  };
};

type MemberFeatureCell = {
  feature: string;
  uses: number;
  activeDays: number;
  covered: boolean;
  partial: boolean;
};

type MembersUsageResponse = {
  from: string;
  to: string;
  days: number;
  departmentId: string;
  departmentName: string;
  features: string[];
  rows: {
    userId: string;
    userName: string;
    departmentId: string;
    departmentName: string;
    status: string;
    reported: boolean;
    deviceCount: number;
    cells: MemberFeatureCell[];
  }[];
};

type CalendarDay = {
  day: string;
  uses: number;
  users: number;
  coveredUsers: number;
  rosterUsers: number;
  partial: boolean;
  hasData: boolean;
};

type CalendarResponse = {
  from: string;
  to: string;
  days: number;
  feature: string;
  departmentId?: string;
  departmentName?: string;
  userId?: string;
  userName?: string;
  summary: FeatureCell;
  calendar: CalendarDay[];
  dayDetail?: {
    userId: string;
    userName: string;
    departmentName: string;
    uses: number;
    state: "used" | "zero" | "partial" | "unknown";
  }[];
  selectedDay?: string;
};

type DeptOption = { id: string; name: string };

const featureLabelsZh: Record<string, string> = {
  "work-panel": "工作台",
  kanban: "看板",
  "browser-use": "浏览器",
  plugins: "插件",
  tunnel: "隧道",
  "agent-platform": "智能体",
  "conversation-share": "会话分享",
  marketplace: "应用市场",
  pet: "桌面宠物",
  "agent-webclient": "网页客户端",
  startup: "启动",
  shell: "终端",
  identity: "身份认证",
  services: "服务",
  updates: "更新",
};

function bandsFor(measure: Measure, period: number, daily = false): [number, number, number] {
  if (daily) return [1, 3, 6];
  if (measure === "users") return [1, 3, 8];
  if (measure === "activeDays") return [Math.max(1, Math.ceil(period / 7)), Math.ceil(period / 3), Math.ceil((period * 2) / 3)];
  if (measure === "adoptionRate") return [25, 50, 75];
  return [Math.ceil(period / 2), period * 2, period * 5];
}

function levelOf(val: number, limits: [number, number, number]) {
  if (val <= 0) return 0;
  let lvl = 1;
  for (const limit of limits) {
    if (val > limit) lvl++;
  }
  return lvl;
}

export function OrgUsage({
  projects,
  activeProjectId,
  initialJump,
}: {
  projects: Project[];
  activeProjectId: string;
  initialJump?: HeatmapJump;
}) {
  const { t, locale } = useI18n();
  const [projectId, setProjectId] = useState(
    initialJump?.scopeAll ? "" : (initialJump?.projectId ?? activeProjectId),
  );
  const [days, setDays] = useState("30");
  const [measure, setMeasure] = useState<Measure>("uses");
  const [filterDept, setFilterDept] = useState(initialJump?.departmentId ?? "");
  const [includeSubtree, setIncludeSubtree] = useState(
    initialJump?.includeSubtree ?? true,
  );
  const [search, setSearch] = useState("");
  const [os, setOS] = useState(initialJump?.os ?? "");
  const [osVersion, setOSVersion] = useState(initialJump?.osVersion ?? "");
  const [desktopVersion, setDesktopVersion] = useState(
    initialJump?.desktopVersion ?? "",
  );
  const [arch, setArch] = useState(initialJump?.arch ?? "");

  // Drilldown state
  const [focusedDept, setFocusedDept] = useState(
    initialJump?.departmentId ?? "",
  );
  const [focusedUser, setFocusedUser] = useState<{
    id: string;
    name: string;
  } | null>(
    initialJump?.userId
      ? { id: initialJump.userId, name: initialJump.userName ?? initialJump.userId }
      : null,
  );
  const [focusedFeature, setFocusedFeature] = useState(
    initialJump?.feature ?? "work-panel",
  );
  const [selectedDay, setSelectedDay] = useState("");
  const [reading, setReading] = useState("");

  const debouncedSearch = useDebouncedValue(search.trim());
  const debouncedOSVer = useDebouncedValue(osVersion.trim());
  const debouncedDesktop = useDebouncedValue(desktopVersion.trim());

  const depts = useQuery({
    queryKey: ["org-departments"],
    queryFn: ({ signal }) =>
      request<{ items: DeptOption[] }>(
        "/admin/org/departments",
        "GET",
        undefined,
        undefined,
        signal,
      ),
  });

  const buildParams = (extra: Record<string, string | undefined> = {}) => {
    const p = new URLSearchParams({ days });
    if (!projectId) p.set("scope", "all");
    if (debouncedSearch) p.set("q", debouncedSearch);
    if (os) p.set("os", os);
    if (debouncedOSVer) p.set("osVersion", debouncedOSVer);
    if (debouncedDesktop) p.set("desktopVersion", debouncedDesktop);
    if (arch) p.set("arch", arch);
    for (const [k, v] of Object.entries(extra)) {
      if (v) p.set(k, v);
    }
    return p.toString();
  };

  const matrixParams = buildParams({
    departmentId: filterDept || undefined,
    includeSubtree: filterDept ? String(includeSubtree) : undefined,
  });
  const matrix = useQuery({
    queryKey: ["org-usage-matrix", projectId || "all", matrixParams],
    enabled: !focusedDept,
    queryFn: ({ signal }) =>
      request<MatrixResponse>(
        "/admin/org/usage/matrix?" + matrixParams,
        "GET",
        undefined,
        projectId || undefined,
        signal,
      ),
  });

  const memberParams = buildParams({
    departmentId: focusedDept || undefined,
    includeSubtree: focusedDept ? String(includeSubtree) : undefined,
  });
  const members = useQuery({
    queryKey: ["org-usage-members", projectId || "all", memberParams],
    enabled: !!focusedDept,
    queryFn: ({ signal }) =>
      request<MembersUsageResponse>(
        "/admin/org/usage/members?" + memberParams,
        "GET",
        undefined,
        projectId || undefined,
        signal,
      ),
  });

  const calParams = buildParams({
    departmentId: focusedDept || undefined,
    includeSubtree: focusedDept ? String(includeSubtree) : undefined,
    userId: focusedUser?.id || undefined,
    feature: focusedFeature,
    day: selectedDay || undefined,
  });
  const calendar = useQuery({
    queryKey: ["org-usage-calendar", projectId || "all", calParams],
    enabled: !!focusedDept && !!focusedFeature,
    queryFn: ({ signal }) =>
      request<CalendarResponse>(
        "/admin/org/usage/calendar?" + calParams,
        "GET",
        undefined,
        projectId || undefined,
        signal,
      ),
  });

  const featureName = (key: string) =>
    locale === "zh-CN" ? (featureLabelsZh[key] ?? key) : key;

  const periodNum = Number(days);
  const limits = bandsFor(measure, periodNum);
  const dailyLimits = bandsFor("uses", periodNum, true);

  const legendBands =
    measure === "adoptionRate"
      ? ["0%", "1–25%", "26–50%", "51–75%", "76%+"]
      : measure === "users"
        ? ["0", "1", "2–3", "4–8", "9+"]
        : measure === "activeDays"
          ? ["0", `1–${limits[0]}`, `${limits[0] + 1}–${limits[1]}`, `${limits[1] + 1}–${limits[2]}`, `${limits[2] + 1}+`]
          : ["0", `1–${limits[0]}`, `${limits[0] + 1}–${limits[1]}`, `${limits[1] + 1}–${limits[2]}`, `${limits[2] + 1}+`];

  const hasFilters = Boolean(
    filterDept || search || os || osVersion || desktopVersion || arch,
  );

  function reset() {
    setFilterDept("");
    setIncludeSubtree(true);
    setSearch("");
    setOS("");
    setOSVersion("");
    setDesktopVersion("");
    setArch("");
    setFocusedDept("");
    setFocusedUser(null);
    setSelectedDay("");
    setReading("");
  }

  const activeQuery = focusedDept ? members : matrix;
  const calData = calendar.data;
  const startWeekdayOffset = calData?.from
    ? (new Date(calData.from + "T00:00:00Z").getUTCDay() + 6) % 7
    : 0;

  return (
    <section className="org-usage-view">
      <div className="panel device-filters">
        <div className="device-filter-row">
          <select
            aria-label={t("Project scope")}
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
          >
            <option value="">{t("All projects")}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.environment ? " · " + p.environment : ""}
              </option>
            ))}
          </select>
          <select
            aria-label={t("Period")}
            value={days}
            onChange={(e) => {
              setDays(e.target.value);
              setSelectedDay("");
            }}
          >
            {[7, 30, 90].map((d) => (
              <option key={d} value={d}>
                {t("Last " + d + " days")}
              </option>
            ))}
          </select>
          <select
            aria-label={t("Metric")}
            value={measure}
            onChange={(e) => setMeasure(e.target.value as Measure)}
          >
            <option value="uses">{t("Uses")}</option>
            <option value="users">{t("Active users")}</option>
            <option value="activeDays">{t("Active days")}</option>
            <option value="adoptionRate">{t("Adoption rate")}</option>
          </select>
          <select
            aria-label={t("Department")}
            value={filterDept}
            onChange={(e) => {
              setFilterDept(e.target.value);
              setFocusedDept("");
              setFocusedUser(null);
            }}
          >
            <option value="">{t("All departments")}</option>
            {(depts.data?.items ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <label className="check">
            <input
              type="checkbox"
              checked={includeSubtree}
              onChange={(e) => setIncludeSubtree(e.target.checked)}
            />
            {t("Include sub-departments")}
          </label>
          <SearchField
            label={t("Search user or department")}
            placeholder={t("Name, ID, account, department")}
            value={search}
            onChange={setSearch}
          />
          <select
            aria-label={t("Operating system")}
            value={os}
            onChange={(e) => setOS(e.target.value)}
          >
            <option value="">{t("All systems")}</option>
            {Object.entries(systems).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <input
            type="search"
            aria-label={t("OS version")}
            placeholder={t("OS version (prefix)")}
            value={osVersion}
            onChange={(e) => setOSVersion(e.target.value)}
          />
          <input
            type="search"
            aria-label={t("Desktop version")}
            placeholder={t("Desktop version")}
            value={desktopVersion}
            onChange={(e) => setDesktopVersion(e.target.value)}
          />
          <select
            aria-label={t("Architecture")}
            value={arch}
            onChange={(e) => setArch(e.target.value)}
          >
            <option value="">{t("All architectures")}</option>
            {["arm64", "x64", "amd64", "unknown"].map((a) => (
              <option key={a} value={a}>
                {a.toUpperCase()}
              </option>
            ))}
          </select>
          <IconButton label={t("Reset")} disabled={!hasFilters && !focusedDept} onClick={reset}>
            <RotateCcw size={16} />
          </IconButton>
          <IconButton
            label={t("Refresh")}
            disabled={activeQuery.isFetching}
            onClick={() => {
              void matrix.refetch();
              if (focusedDept) {
                void members.refetch();
                void calendar.refetch();
              }
            }}
          >
            <RefreshCw size={16} />
          </IconButton>
        </div>
      </div>

      <section className="panel list-panel">
        <header className="telemetry-controls">
          <div className="actions">
            {focusedDept && (
              <button
                onClick={() => {
                  setFocusedDept("");
                  setFocusedUser(null);
                  setSelectedDay("");
                  setReading("");
                }}
              >
                <ArrowLeft size={14} />
                {t("All departments")}
              </button>
            )}
            <h3>
              {focusedDept
                ? members.data?.departmentName || focusedDept
                : t("Department × Feature")}
            </h3>
            {activeQuery.data && (
              <small>
                {activeQuery.data.from} – {activeQuery.data.to} · UTC
              </small>
            )}
          </div>
        </header>

        <QueryFeedback query={activeQuery} />

        {!focusedDept && matrix.data && (
          matrix.data.rows.length === 0 ? (
            <EmptyState title="No department usage data yet" />
          ) : (
            <div className="table-wrap">
              <table className="heatmap-table">
                <thead>
                  <tr>
                    <th>{t("Department")}</th>
                    {matrix.data.features.map((f) => (
                      <th key={f}>{featureName(f)}</th>
                    ))}
                    <th className="numeric">{t("Roster coverage")}</th>
                  </tr>
                </thead>
                <tbody>
                  {matrix.data.rows.map((row) => (
                    <tr key={row.departmentId}>
                      <td>
                        <strong>
                          {row.unknown
                            ? t("Unknown attribution")
                            : row.departmentName}
                        </strong>
                      </td>
                      {row.cells.map((cell) => {
                        const rawVal =
                          measure === "adoptionRate"
                            ? cell.adoptionRate != null
                              ? Math.round(cell.adoptionRate * 100)
                              : 0
                            : cell[measure];
                        const lvl = levelOf(rawVal, limits);
                        const display = !cell.hasData
                          ? "—"
                          : measure === "adoptionRate"
                            ? `${rawVal}%`
                            : (cell.partial ? "≥" : "") + integer(rawVal);
                        const tip = cell.hasData
                          ? `${row.unknown ? t("Unknown attribution") : row.departmentName} · ${featureName(cell.feature)} · ${cell.partial ? t("Partial coverage") + ", " : ""}${integer(cell.uses)} ${t("Uses")}, ${integer(cell.users)} ${t("Active users")}, ${integer(cell.activeDays)} ${t("Active days")}, ${t("Covered")} ${cell.coveredUsers}/${row.rosterUsers || cell.coveredUsers}`
                          : `${row.unknown ? t("Unknown attribution") : row.departmentName} · ${featureName(cell.feature)} · ${t("No data")}`;
                        return (
                          <td key={cell.feature}>
                            <button
                              type="button"
                              className={
                                "hm-sq " +
                                (cell.hasData ? "l" + lvl : "missing") +
                                (cell.partial ? " partial" : "")
                              }
                              title={tip}
                              aria-label={tip}
                              onClick={() => {
                                setFocusedDept(row.departmentId);
                                setFocusedFeature(cell.feature);
                                setFocusedUser(null);
                                setSelectedDay("");
                              }}
                            >
                              {display}
                            </button>
                          </td>
                        );
                      })}
                      <td className="numeric">
                        {row.unknown
                          ? `${integer(row.reportedUsers)} / —`
                          : `${integer(row.reportedUsers)} / ${integer(row.rosterUsers)}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {focusedDept && members.data && (
          members.data.rows.length === 0 ? (
            <EmptyState title="No members in this department" />
          ) : (
            <div className="table-wrap">
              <table className="heatmap-table">
                <thead>
                  <tr>
                    <th>{t("Member")}</th>
                    {members.data.features.map((f) => (
                      <th key={f}>{featureName(f)}</th>
                    ))}
                    <th className="numeric">{t("Devices")}</th>
                  </tr>
                </thead>
                <tbody>
                  {members.data.rows.map((m) => (
                    <tr key={m.userId || m.userName}>
                      <td>
                        <strong>{m.userName}</strong>
                        {m.userId && <div className="muted-cell">{m.userId}</div>}
                      </td>
                      {m.cells.map((cell) => {
                        const rawVal =
                          measure === "activeDays"
                            ? cell.activeDays
                            : measure === "users" || measure === "adoptionRate"
                              ? cell.uses > 0
                                ? 1
                                : 0
                              : cell.uses;
                        const lvl = levelOf(
                          rawVal,
                          measure === "users" || measure === "adoptionRate"
                            ? [0, 0, 1]
                            : limits,
                        );
                        const display = !cell.covered
                          ? "—"
                          : (cell.partial ? "≥" : "") + integer(rawVal);
                        const selected =
                          focusedFeature === cell.feature &&
                          (!focusedUser || focusedUser.id === m.userId);
                        const tip = cell.covered
                          ? `${m.userName} · ${featureName(cell.feature)} · ${integer(cell.uses)} ${t("Uses")}, ${integer(cell.activeDays)} ${t("Active days")}${cell.partial ? " (" + t("Partial coverage") + ")" : ""}`
                          : `${m.userName} · ${featureName(cell.feature)} · ${t("No data")}`;
                        return (
                          <td key={cell.feature}>
                            <button
                              type="button"
                              className={
                                "hm-sq " +
                                (cell.covered ? "l" + lvl : "missing") +
                                (cell.partial ? " partial" : "")
                              }
                              aria-pressed={selected}
                              title={tip}
                              aria-label={tip}
                              onClick={() => {
                                setFocusedFeature(cell.feature);
                                if (m.userId) {
                                  setFocusedUser({ id: m.userId, name: m.userName });
                                }
                                setSelectedDay("");
                              }}
                            >
                              {display}
                            </button>
                          </td>
                        );
                      })}
                      <td className="numeric">{integer(m.deviceCount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        <footer className="hm-legend">
          {legendBands.map((label, i) => (
            <span key={label} className="hm-legend-item">
              <span className={"hm-sq l" + i} aria-hidden="true" />
              {label}
            </span>
          ))}
          <span className="hm-legend-item">
            <span className="hm-sq partial" aria-hidden="true" />
            {t("Partial coverage")}
          </span>
          <span className="hm-legend-item">
            <span className="hm-sq missing" aria-hidden="true" />
            {t("No data")}
          </span>
        </footer>
      </section>

      {focusedDept && (
        <section className="panel hm-calendar-panel">
          <header className="telemetry-controls">
            <div className="actions">
              <h3>
                {focusedUser?.name || calData?.departmentName || focusedDept} ·{" "}
                {featureName(focusedFeature)}
              </h3>
              {calData && (
                <>
                  <span className="pill Enabled">
                    {calData.summary.hasData
                      ? `${calData.summary.partial ? "≥" : ""}${integer(calData.summary.uses)} ${t("Uses")} · ${integer(calData.summary.users)} ${t("Active users")}`
                      : t("No data")}
                  </span>
                  <small>
                    {t("Covered")}: {calData.summary.coveredUsers} /{" "}
                    {calData.summary.rosterUsers || calData.summary.coveredUsers}
                  </small>
                </>
              )}
            </div>
            {focusedUser && (
              <button
                onClick={() => {
                  setFocusedUser(null);
                  setSelectedDay("");
                }}
              >
                {t("View department total")}
              </button>
            )}
          </header>

          <QueryFeedback query={calendar} />

          {calData && (
            <>
              <div className="table-wrap">
                <div className="hm-cal">
                  {(locale === "zh-CN"
                    ? ["一", "二", "三", "四", "五", "六", "日"]
                    : ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
                  ).map((d) => (
                    <span className="hm-cal-day" key={d}>
                      {d}
                    </span>
                  ))}
                  {Array.from({ length: startWeekdayOffset }, (_, i) => (
                    <span key={"pad-" + i} />
                  ))}
                  {calData.calendar.map((day) => {
                    const lvl = levelOf(day.uses, dailyLimits);
                    const tip = day.hasData
                      ? `${day.day} · ${day.partial ? t("Partial coverage") + ", ≥" : ""}${integer(day.uses)} ${t("Uses")}, ${integer(day.users)} ${t("Active users")}, ${t("Covered")} ${day.coveredUsers}/${day.rosterUsers || day.coveredUsers}`
                      : `${day.day} · ${t("No data")}`;
                    return (
                      <button
                        key={day.day}
                        type="button"
                        className={
                          "hm-sq " +
                          (day.hasData ? "l" + lvl : "missing") +
                          (day.partial ? " partial" : "")
                        }
                        aria-pressed={selectedDay === day.day}
                        title={tip}
                        aria-label={tip}
                        onMouseEnter={() => setReading(tip)}
                        onFocus={() => setReading(tip)}
                        onClick={() => {
                          setReading(tip);
                          setSelectedDay(day.day);
                        }}
                      >
                        {!day.hasData ? "—" : day.partial ? "≥" + day.uses : day.uses}
                      </button>
                    );
                  })}
                </div>
              </div>
              <p role="status">
                {reading || t("Select a day square to inspect daily counts and member coverage.")}
              </p>

              {calData.dayDetail && calData.selectedDay && (
                <div className="hm-day-detail">
                  <h4>
                    {calData.selectedDay} · {t("Daily member breakdown")}
                  </h4>
                  <div className="dist-chips">
                    {calData.dayDetail.map((m) => (
                      <span
                        key={m.userId}
                        className={
                          "pill " +
                          (m.state === "used"
                            ? "Enabled"
                            : m.state === "partial"
                              ? "Open"
                              : "")
                        }
                      >
                        {m.userName} ·{" "}
                        {m.state === "used"
                          ? `${integer(m.uses)} ${t("Uses")}`
                          : m.state === "zero"
                            ? t("Confirmed 0")
                            : m.state === "partial"
                              ? `≥${integer(m.uses)}`
                              : t("No data")}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </section>
  );
}
