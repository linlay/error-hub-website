import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  RefreshCw,
  RotateCcw,
  Unlink,
  Users,
} from "lucide-react";
import { request } from "./api";
import { useI18n } from "./i18n";
import {
  CopyValueButton,
  EmptyState,
  IconButton,
  ManagementDialog,
  QueryFeedback,
  SearchField,
  integer,
  useDebouncedValue,
} from "./components";
import { modesText, systems } from "./Telemetry";
import type { DeviceFilterState, HeatmapJump, Project } from "./types";

type Bin = { key: string; value: string; devices: number };

type DeviceItem = {
  projectId: string;
  projectName: string;
  projectEnvironment: string;
  projectKind: string;
  projectEnabled: boolean;
  installationId: string;
  deploymentMode: string;
  channel: string;
  version: string;
  desktopVersion: string;
  os: string;
  osVersion: string;
  arch: string;
  memoryGB?: number;
  components?: Record<string, string>;
  toolchains?: Record<string, string>;
  hardware?: Record<string, string | number>;
  firstSeen: number;
  lastSeen: number;
  userId?: string;
  userName?: string;
  userStatus?: string;
  departmentId?: string;
  departmentName?: string;
  ssoSubject?: string;
  bindingStatus?: "bound" | "unbound" | "unmatched" | "inactive";
  boundAt?: number;
};

type DevicePage = {
  items: DeviceItem[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    total: number;
    systems: Bin[];
    osVersions: Bin[];
    desktopVersions: Bin[];
    versions: Bin[];
    architectures: Bin[];
    boundUsers?: number;
    unboundDevices?: number;
  };
  facets: {
    versions: string[];
    desktopVersions: string[];
    osVersions: Bin[];
  };
};

type DeptOption = {
  id: string;
  parentId: string;
  name: string;
};

const MISSING_DESKTOP = "__missing__";
const channels = ["stable", "beta", "canary", "internal"];
const arches = ["arm64", "x64", "amd64", "unknown"];
const hardwareNames: Record<string, string> = {
  manufacturer: "Manufacturer",
  model: "Device model",
  cpuModel: "CPU model",
  cpuCores: "Logical cores",
  gpuModel: "GPU model",
  memoryGB: "Memory (GB)",
  diskFreeBucket: "Free disk space",
};

function relativeTime(ms: number, locale: string) {
  const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60000));
  if (locale === "zh-CN") {
    if (diffMin < 1) return "刚刚";
    if (diffMin < 60) return `${diffMin} 分钟前`;
    if (diffMin < 1440) return `${Math.floor(diffMin / 60)} 小时前`;
    return `${Math.floor(diffMin / 1440)} 天前`;
  }
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffMin < 1440) return `${Math.floor(diffMin / 60)}h ago`;
  return `${Math.floor(diffMin / 1440)}d ago`;
}

function fullTime(ms: number, locale: string) {
  return new Date(ms).toLocaleString(locale, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
    hour12: false,
  });
}

function toDatetimeLocal(ms: string) {
  if (!ms) return "";
  const d = new Date(Number(ms));
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function Devices({
  projects,
  activeProjectId,
  admin,
  initialFilter,
  onSwitchToOrg,
  onOpenUser,
  onOpenHeatmap,
}: {
  projects: Project[];
  activeProjectId: string;
  admin: boolean;
  initialFilter?: DeviceFilterState;
  onSwitchToOrg?: (filter: DeviceFilterState) => void;
  onOpenUser?: (userId: string) => void;
  onOpenHeatmap?: (jump: HeatmapJump) => void;
}) {
  const { t, locale } = useI18n();
  const [projectId, setProjectId] = useState(
    !admin
      ? activeProjectId
      : initialFilter?.projectId
        ? initialFilter.projectId
        : "",
  );
  const [prefix, setPrefix] = useState(initialFilter?.prefix ?? "");
  const [os, setOS] = useState(initialFilter?.os ?? "");
  const [osVersion, setOSVersion] = useState(initialFilter?.osVersion ?? "");
  const [version, setVersion] = useState(initialFilter?.version ?? "");
  const [desktopVersion, setDesktopVersion] = useState(
    initialFilter?.desktopVersion ?? "",
  );
  const [arch, setArch] = useState(initialFilter?.arch ?? "");
  const [mode, setMode] = useState(initialFilter?.deploymentMode ?? "");
  const [channel, setChannel] = useState(initialFilter?.channel ?? "");
  const [days, setDays] = useState(initialFilter?.days ?? "");
  const [fromMs, setFromMs] = useState("");
  const [toMs, setToMs] = useState("");
  const [departmentId, setDepartmentId] = useState(
    initialFilter?.departmentId ?? "",
  );
  const [includeSubtree, setIncludeSubtree] = useState(
    initialFilter?.includeSubtree ?? true,
  );
  const [userQuery, setUserQuery] = useState(initialFilter?.userQuery ?? "");
  const [binding, setBinding] = useState(initialFilter?.binding ?? "");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [selected, setSelected] = useState<DeviceItem>();

  const debouncedPrefix = useDebouncedValue(prefix.trim().toLowerCase());
  const debouncedOSVer = useDebouncedValue(osVersion.trim());
  const debouncedVersion = useDebouncedValue(version.trim());
  const debouncedDesktop = useDebouncedValue(desktopVersion.trim());
  const debouncedUser = useDebouncedValue(userQuery.trim());

  const validPrefix = !debouncedPrefix || /^[a-f0-9]{1,12}$/.test(debouncedPrefix);
  const validOSVer = !debouncedOSVer || /^[a-z0-9][a-z0-9.-]{0,63}$/.test(debouncedOSVer);
  const semverRe = /^[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}(-(alpha|beta|rc|canary|internal)\.[0-9]{1,6})?$/;
  const validVer = !debouncedVersion || semverRe.test(debouncedVersion);
  const validDesktop =
    !debouncedDesktop ||
    debouncedDesktop === MISSING_DESKTOP ||
    semverRe.test(debouncedDesktop);
  const validRange =
    !fromMs || !toMs || Number(fromMs) < Number(toMs);
  const inputsValid = validPrefix && validOSVer && validVer && validDesktop && validRange;

  const depts = useQuery({
    queryKey: ["org-departments"],
    enabled: admin,
    queryFn: ({ signal }) =>
      request<{ items: DeptOption[] }>(
        "/admin/org/departments",
        "GET",
        undefined,
        undefined,
        signal,
      ),
  });

  const effectiveProject = admin ? projectId : activeProjectId;
  const params = new URLSearchParams();
  if (admin && !effectiveProject) params.set("scope", "all");
  if (debouncedPrefix) params.set("prefix", debouncedPrefix);
  if (os) params.set("os", os);
  if (debouncedOSVer) params.set("osVersion", debouncedOSVer);
  if (debouncedVersion) params.set("version", debouncedVersion);
  if (debouncedDesktop) params.set("desktopVersion", debouncedDesktop);
  if (arch) params.set("arch", arch);
  if (mode) params.set("deploymentMode", mode);
  if (channel) params.set("channel", channel);
  if (days && days !== "custom") params.set("days", days);
  if (days === "custom") {
    if (fromMs) params.set("from", fromMs);
    if (toMs) params.set("to", toMs);
  }
  if (admin && departmentId) {
    params.set("departmentId", departmentId);
    params.set("includeSubtree", String(includeSubtree));
  }
  if (admin && debouncedUser) params.set("userQuery", debouncedUser);
  if (admin && binding) params.set("binding", binding);
  params.set("page", String(page));
  params.set("pageSize", String(pageSize));

  const query = useQuery({
    queryKey: ["devices", effectiveProject || "all", params.toString()],
    enabled: inputsValid,
    queryFn: ({ signal }) =>
      request<DevicePage>(
        "/admin/profiles/devices?" + params.toString(),
        "GET",
        undefined,
        effectiveProject || undefined,
        signal,
      ),
  });

  const unbind = useMutation({
    mutationFn: (item: DeviceItem) =>
      request(
        `/admin/org/bindings/${encodeURIComponent(item.projectId)}/${encodeURIComponent(item.installationId)}`,
        "DELETE",
      ),
    onSuccess: async () => {
      setSelected(undefined);
      await query.refetch();
    },
  });

  const data = query.data;
  useEffect(() => {
    if (data && !data.items.length && page > 1) {
      setPage(Math.max(1, Math.ceil(data.total / data.pageSize)));
    }
  }, [data, page]);

  const hasFilters = Boolean(
    prefix ||
      os ||
      osVersion ||
      version ||
      desktopVersion ||
      arch ||
      mode ||
      channel ||
      days ||
      departmentId ||
      userQuery ||
      binding,
  );

  function resetFilters() {
    setPrefix("");
    setOS("");
    setOSVersion("");
    setVersion("");
    setDesktopVersion("");
    setArch("");
    setMode("");
    setChannel("");
    setDays("");
    setFromMs("");
    setToMs("");
    setDepartmentId("");
    setIncludeSubtree(true);
    setUserQuery("");
    setBinding("");
    setPage(1);
  }

  function changeAndResetPage<T>(setter: (v: T) => void) {
    return (v: T) => {
      setter(v);
      setPage(1);
    };
  }

  const summary = data?.summary;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section className="devices-view">
      <div className="panel device-filters">
        <div className="device-filter-row">
          {admin && (
            <select
              aria-label={t("Project scope")}
              value={projectId}
              onChange={(e) => {
                setProjectId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t("All projects")}</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.environment ? " · " + p.environment : ""}
                  {!p.enabled ? " (" + t("Paused") + ")" : ""}
                </option>
              ))}
            </select>
          )}
          <SearchField
            label={t("Installation ID prefix")}
            placeholder={t("Installation ID prefix")}
            value={prefix}
            invalid={!validPrefix}
            onChange={changeAndResetPage(setPrefix)}
          />
          <select
            aria-label={t("Operating system")}
            value={os}
            onChange={(e) => {
              setOS(e.target.value);
              setOSVersion("");
              setPage(1);
            }}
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
            list="device-os-versions"
            aria-label={t("OS version")}
            placeholder={t("OS version (prefix)")}
            value={osVersion}
            aria-invalid={!validOSVer}
            onChange={(e) => changeAndResetPage(setOSVersion)(e.target.value)}
          />
          <datalist id="device-os-versions">
            {(data?.facets.osVersions ?? []).map((b) => (
              <option
                key={b.key + ":" + b.value}
                value={b.value}
                label={`${systems[b.key] ?? b.key} ${b.value} (${b.devices})`}
              />
            ))}
          </datalist>
          <input
            type="search"
            list="device-desktop-versions"
            aria-label={t("Desktop version")}
            placeholder={t("Desktop version")}
            value={desktopVersion === MISSING_DESKTOP ? "" : desktopVersion}
            aria-invalid={!validDesktop}
            onChange={(e) => changeAndResetPage(setDesktopVersion)(e.target.value)}
          />
          <datalist id="device-desktop-versions">
            {(data?.facets.desktopVersions ?? []).map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
          <input
            type="search"
            list="device-app-versions"
            aria-label={t("App version")}
            placeholder={t("App version")}
            value={version}
            aria-invalid={!validVer}
            onChange={(e) => changeAndResetPage(setVersion)(e.target.value)}
          />
          <datalist id="device-app-versions">
            {(data?.facets.versions ?? []).map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
          <select
            aria-label={t("Architecture")}
            value={arch}
            onChange={(e) => changeAndResetPage(setArch)(e.target.value)}
          >
            <option value="">{t("All architectures")}</option>
            {arches.map((a) => (
              <option key={a} value={a}>
                {a === "unknown" ? t("Unknown") : a.toUpperCase()}
              </option>
            ))}
          </select>
          <select
            aria-label={t("Deployment")}
            value={mode}
            onChange={(e) => changeAndResetPage(setMode)(e.target.value)}
          >
            <option value="">{t("All deployments")}</option>
            {Object.entries(modesText).map(([k, v]) => (
              <option key={k} value={k}>
                {t(v)}
              </option>
            ))}
          </select>
          <select
            aria-label={t("Release channel")}
            value={channel}
            onChange={(e) => changeAndResetPage(setChannel)(e.target.value)}
          >
            <option value="">{t("All channels")}</option>
            {channels.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            aria-label={t("Last reported")}
            value={days}
            onChange={(e) => {
              setDays(e.target.value);
              if (e.target.value !== "custom") {
                setFromMs("");
                setToMs("");
              }
              setPage(1);
            }}
          >
            <option value="">{t("All retained")}</option>
            <option value="1">{t("Last 24 hours")}</option>
            <option value="7">{t("Last 7 days")}</option>
            <option value="30">{t("Last 30 days")}</option>
            <option value="90">{t("Last 90 days")}</option>
            <option value="custom">{t("Custom range")}</option>
          </select>
          <IconButton
            label={t("Reset")}
            disabled={!hasFilters}
            onClick={resetFilters}
          >
            <RotateCcw size={16} />
          </IconButton>
          <IconButton
            label={t("Refresh")}
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw size={16} />
          </IconButton>
        </div>

        {days === "custom" && (
          <div className="device-filter-row">
            <label className="inline-field">
              <span>{t("From")}</span>
              <input
                type="datetime-local"
                aria-label={t("From")}
                value={toDatetimeLocal(fromMs)}
                onChange={(e) => {
                  const ms = e.target.value ? String(Date.parse(e.target.value)) : "";
                  setFromMs(ms);
                  setPage(1);
                }}
              />
            </label>
            <label className="inline-field">
              <span>{t("To")}</span>
              <input
                type="datetime-local"
                aria-label={t("To")}
                value={toDatetimeLocal(toMs)}
                onChange={(e) => {
                  const ms = e.target.value ? String(Date.parse(e.target.value)) : "";
                  setToMs(ms);
                  setPage(1);
                }}
              />
            </label>
          </div>
        )}

        {admin && (
          <div className="device-filter-row">
            <select
              aria-label={t("Department")}
              value={departmentId}
              onChange={(e) => changeAndResetPage(setDepartmentId)(e.target.value)}
            >
              <option value="">{t("All departments")}</option>
              {(depts.data?.items ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.id})
                </option>
              ))}
            </select>
            {departmentId && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={includeSubtree}
                  onChange={(e) => changeAndResetPage(setIncludeSubtree)(e.target.checked)}
                />
                {t("Include sub-departments")}
              </label>
            )}
            <SearchField
              label={t("Search user or account")}
              placeholder={t("User name, ID, or SSO subject")}
              value={userQuery}
              onChange={changeAndResetPage(setUserQuery)}
            />
            <select
              aria-label={t("Binding status")}
              value={binding}
              onChange={(e) => changeAndResetPage(setBinding)(e.target.value)}
            >
              <option value="">{t("All bindings")}</option>
              <option value="bound">{t("Bound")}</option>
              <option value="unbound">{t("Unbound")}</option>
              <option value="unmatched">{t("Unmatched SSO")}</option>
            </select>
            {desktopVersion === MISSING_DESKTOP && (
              <button
                className="chip"
                onClick={() => changeAndResetPage(setDesktopVersion)("")}
              >
                {t("Desktop version")} · {t("Not reported")} ×
              </button>
            )}
          </div>
        )}

        {!inputsValid && (
          <div role="alert">
            {!validPrefix
              ? t("Enter 1 to 12 hexadecimal characters for installation ID.")
              : !validRange
                ? t("Start time must be earlier than end time.")
                : t("Check the version or OS version format.")}
          </div>
        )}
      </div>

      {summary && (
        <div className="panel device-summary-panel">
          <header className="telemetry-controls">
            <div className="summary-counters">
              <span>
                <b>{integer(summary.total)}</b> {t("Matching installations")}
              </span>
              {admin && summary.boundUsers != null && (
                <span>
                  <b>{integer(summary.boundUsers)}</b> {t("Bound users")}
                </span>
              )}
              {admin && summary.unboundDevices != null && (
                <span>
                  <b>{integer(summary.unboundDevices)}</b> {t("Unbound installations")}
                </span>
              )}
            </div>
            {admin && onSwitchToOrg && (
              <button
                onClick={() =>
                  onSwitchToOrg({
                    projectId: effectiveProject || undefined,
                    scopeAll: !effectiveProject,
                    os: os || undefined,
                    osVersion: osVersion || undefined,
                    version: version || undefined,
                    desktopVersion: desktopVersion || undefined,
                    arch: arch || undefined,
                    deploymentMode: mode || undefined,
                    channel: channel || undefined,
                    days: days && days !== "custom" ? days : undefined,
                    departmentId: departmentId || undefined,
                    includeSubtree,
                    userQuery: userQuery || undefined,
                  })
                }
              >
                <Users size={15} />
                {t("View by people")}
              </button>
            )}
          </header>

          {summary.total > 0 && (
            <div className="device-dist-grid">
              <div className="device-dist-card">
                <h4>
                  {t("Operating system")}{" "}
                  <small>/{integer(summary.total)}</small>
                </h4>
                <div className="dist-chips">
                  {summary.systems.slice(0, 8).map((b) => (
                    <button
                      key={b.key}
                      className="dist-chip"
                      aria-pressed={os === b.key}
                      onClick={() => {
                        setOS(os === b.key ? "" : b.key);
                        setOSVersion("");
                        setPage(1);
                      }}
                    >
                      <span>{systems[b.key] ?? b.key}</span>
                      <b>{integer(b.devices)}</b>
                      <small>{((100 * b.devices) / summary.total).toFixed(1)}%</small>
                    </button>
                  ))}
                </div>
              </div>

              <div className="device-dist-card">
                <h4>
                  {t("OS version")} <small>/{integer(summary.total)}</small>
                </h4>
                <div className="dist-chips">
                  {summary.osVersions.slice(0, 8).map((b) => (
                    <button
                      key={b.key + ":" + b.value}
                      className="dist-chip"
                      aria-pressed={os === b.key && osVersion === b.value}
                      onClick={() => {
                        setOS(b.key);
                        setOSVersion(b.value);
                        setPage(1);
                      }}
                    >
                      <span>
                        {systems[b.key] ?? b.key} {b.value}
                      </span>
                      <b>{integer(b.devices)}</b>
                      <small>{((100 * b.devices) / summary.total).toFixed(1)}%</small>
                    </button>
                  ))}
                </div>
              </div>

              <div className="device-dist-card">
                <h4>
                  {t("Desktop version")} <small>/{integer(summary.total)}</small>
                </h4>
                <div className="dist-chips">
                  {summary.desktopVersions.slice(0, 8).map((b) => {
                    const target = b.value || MISSING_DESKTOP;
                    return (
                      <button
                        key={target}
                        className="dist-chip"
                        aria-pressed={desktopVersion === target}
                        onClick={() => {
                          setDesktopVersion(desktopVersion === target ? "" : target);
                          setPage(1);
                        }}
                      >
                        <span>{b.value || t("Not reported")}</span>
                        <b>{integer(b.devices)}</b>
                        <small>{((100 * b.devices) / summary.total).toFixed(1)}%</small>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <section className="panel list-panel" aria-busy={query.isFetching}>
        <QueryFeedback query={query} />
        {data &&
          (!data.items.length ? (
            <div className="empty">
              <EmptyState
                title={
                  hasFilters
                    ? "No installations match these filters"
                    : "No reported profiles yet"
                }
              />
              {hasFilters ? (
                <button onClick={resetFilters}>{t("Clear filters")}</button>
              ) : (
                <small>
                  {t(
                    "Check the selected project, client telemetry opt-in, and POST /api/v1/profile integration.",
                  )}
                </small>
              )}
            </div>
          ) : (
            <>
              <div className="table-wrap">
                <table className="pinned-table">
                  <thead>
                    <tr>
                      <th>{t("Project")}</th>
                      <th>{t("Installation ID")}</th>
                      <th>{t("App version")}</th>
                      <th>{t("Desktop version")}</th>
                      <th>{t("Operating system")}</th>
                      <th>{t("OS version")}</th>
                      <th>{t("Architecture")}</th>
                      <th className="numeric">{t("Memory")}</th>
                      <th>{t("Last reported")}</th>
                      {admin && <th>{t("Bound user")}</th>}
                      <th>{t("Details")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((row) => (
                      <tr key={row.projectId + ":" + row.installationId}>
                        <td>
                          <strong>{row.projectName}</strong>
                          {row.projectEnvironment && (
                            <div className="muted-cell">
                              {row.projectEnvironment}
                            </div>
                          )}
                        </td>
                        <td>
                          <code title={row.installationId}>
                            {row.installationId.slice(0, 6)}…
                          </code>
                        </td>
                        <td>{row.version}</td>
                        <td>{row.desktopVersion || "—"}</td>
                        <td>{systems[row.os] ?? row.os}</td>
                        <td>{row.osVersion}</td>
                        <td>
                          {row.arch === "unknown"
                            ? t("Unknown")
                            : row.arch.toUpperCase()}
                        </td>
                        <td className="numeric">
                          {row.memoryGB ? `${row.memoryGB} GB` : "—"}
                        </td>
                        <td title={fullTime(row.lastSeen, locale)}>
                          {relativeTime(row.lastSeen, locale)}
                        </td>
                        {admin && (
                          <td>
                            {row.bindingStatus === "bound" && row.userId ? (
                              <button
                                className="link-button"
                                onClick={() =>
                                  onOpenUser
                                    ? onOpenUser(row.userId!)
                                    : setSelected(row)
                                }
                              >
                                {row.userName}
                                <span className="muted-cell">
                                  {row.departmentName}
                                </span>
                              </button>
                            ) : row.bindingStatus === "unmatched" ? (
                              <span className="pill Open">
                                {t("Unmatched SSO")} · {row.ssoSubject}
                              </span>
                            ) : row.bindingStatus === "inactive" ? (
                              <span className="pill">
                                {row.userName} ({t("Inactive")})
                              </span>
                            ) : (
                              <span className="muted-cell">{t("Unbound")}</span>
                            )}
                          </td>
                        )}
                        <td>
                          <IconButton
                            label={t("View details")}
                            onClick={() => setSelected(row)}
                          >
                            <Eye size={16} />
                          </IconButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <footer className="pagination">
                <span>
                  {t("{count} records", { count: integer(data.total) })}
                </span>
                <select
                  aria-label={t("Page size")}
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                >
                  {[20, 50, 100].map((n) => (
                    <option key={n} value={n}>
                      {n} / {t("Page")}
                    </option>
                  ))}
                </select>
                <IconButton
                  label={t("Previous")}
                  disabled={page <= 1 || query.isFetching}
                  onClick={() => setPage(page - 1)}
                >
                  <ChevronLeft size={16} />
                </IconButton>
                {page} / {totalPages}
                <IconButton
                  label={t("Next")}
                  disabled={page >= totalPages || query.isFetching}
                  onClick={() => setPage(page + 1)}
                >
                  <ChevronRight size={16} />
                </IconButton>
              </footer>
            </>
          ))}
      </section>

      {selected && (
        <ManagementDialog
          title="Installation details"
          onClose={() => setSelected(undefined)}
          busy={unbind.isPending}
        >
          <dl className="event-fields">
            <div>
              <dt>{t("Installation ID")}</dt>
              <dd>
                <code>{selected.installationId}</code>{" "}
                <CopyValueButton label={t("Copy")} value={selected.installationId} />
              </dd>
            </div>
            <div>
              <dt>{t("Project")}</dt>
              <dd>
                {selected.projectName}
                {selected.projectEnvironment
                  ? " · " + selected.projectEnvironment
                  : ""}
                {!selected.projectEnabled ? " (" + t("Paused") + ")" : ""}
              </dd>
            </div>
            <div>
              <dt>{t("App version")}</dt>
              <dd>{selected.version}</dd>
            </div>
            <div>
              <dt>{t("Desktop version")}</dt>
              <dd>{selected.desktopVersion || "—"}</dd>
            </div>
            <div>
              <dt>{t("Operating system")}</dt>
              <dd>
                {systems[selected.os] ?? selected.os} {selected.osVersion} ·{" "}
                {selected.arch}
              </dd>
            </div>
            <div>
              <dt>{t("Deployment")}</dt>
              <dd>
                {t(modesText[selected.deploymentMode] ?? selected.deploymentMode)}{" "}
                · {selected.channel}
              </dd>
            </div>
            <div>
              <dt>{t("First reported")}</dt>
              <dd>{fullTime(selected.firstSeen, locale)}</dd>
            </div>
            <div>
              <dt>{t("Last reported")}</dt>
              <dd>{fullTime(selected.lastSeen, locale)}</dd>
            </div>
          </dl>

          {selected.components && Object.keys(selected.components).length > 0 && (
            <section className="feedback-snapshot">
              <h4>{t("Components")}</h4>
              <div className="snapshot-items">
                {Object.entries(selected.components).map(([k, v]) => (
                  <span key={k} className="pill">
                    {k} · {v}
                  </span>
                ))}
              </div>
            </section>
          )}

          {selected.hardware && Object.keys(selected.hardware).length > 0 && (
            <section className="feedback-snapshot">
              <h4>{t("Hardware")}</h4>
              <div className="snapshot-items">
                {Object.entries(selected.hardware).map(([k, v]) => (
                  <span key={k} className="pill">
                    {t(hardwareNames[k] ?? k)} · {String(v)}
                  </span>
                ))}
              </div>
            </section>
          )}

          {selected.toolchains && Object.keys(selected.toolchains).length > 0 && (
            <section className="feedback-snapshot">
              <h4>{t("Toolchains")}</h4>
              <div className="snapshot-items">
                {Object.entries(selected.toolchains).map(([k, v]) => (
                  <span key={k} className="pill">
                    {k} {v}
                  </span>
                ))}
              </div>
            </section>
          )}

          {admin && (
            <section className="feedback-snapshot">
              <h4>{t("User attribution")}</h4>
              {selected.bindingStatus === "bound" && selected.userId ? (
                <>
                  <p>
                    <strong>{selected.userName}</strong> ({selected.userId}) ·{" "}
                    {selected.departmentName} · SSO: <code>{selected.ssoSubject}</code>
                  </p>
                  {selected.boundAt ? (
                    <small>
                      {t("Bound at")} · {fullTime(selected.boundAt, locale)}
                    </small>
                  ) : null}
                  <div className="actions" style={{ justifyContent: "flex-start" }}>
                    {onOpenHeatmap && (
                      <button
                        onClick={() => {
                          setSelected(undefined);
                          onOpenHeatmap({
                            projectId: selected.projectId,
                            departmentId: selected.departmentId,
                            userId: selected.userId,
                            userName: selected.userName,
                          });
                        }}
                      >
                        {t("View usage heatmap")}
                      </button>
                    )}
                    <button
                      className="danger"
                      disabled={unbind.isPending}
                      onClick={() => {
                        if (confirm(t("Revoke this installation binding?"))) {
                          unbind.mutate(selected);
                        }
                      }}
                    >
                      <Unlink size={14} />
                      {t("Revoke binding")}
                    </button>
                  </div>
                </>
              ) : selected.bindingStatus === "unmatched" ? (
                <>
                  <p>
                    {t("Unmatched SSO subject")}:{" "}
                    <code>{selected.ssoSubject}</code>
                  </p>
                  <button
                    className="danger"
                    disabled={unbind.isPending}
                    onClick={() => {
                      if (confirm(t("Revoke this installation binding?"))) {
                        unbind.mutate(selected);
                      }
                    }}
                  >
                    <Unlink size={14} />
                    {t("Revoke binding")}
                  </button>
                </>
              ) : (
                <p>{t("This installation is not bound to an organization user.")}</p>
              )}
              {unbind.isError && <div role="alert">{t("Request failed")}</div>}
            </section>
          )}
        </ManagementDialog>
      )}
    </section>
  );
}
