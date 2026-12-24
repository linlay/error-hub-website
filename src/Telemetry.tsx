import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  MoveRight,
} from "lucide-react";
import { request } from "./api";
import { useI18n } from "./i18n";
import {
  EmptyState,
  IconButton,
  ManagementDialog,
  QueryFeedback,
  integer,
  useDebouncedValue,
} from "./components";
import type { DeviceFilterState } from "./types";

function useReport<T>(path: string, project?: string) {
  return useQuery({
    queryKey: ["telemetry", project, path],
    queryFn: ({ signal }) =>
      request<T>("/admin/" + path, "GET", undefined, project, signal),
  });
}
type Bin = { key: string; value: string; devices: number };
type Summary = {
  devices: number;
  versions: Bin[];
  systems: Bin[];
  modes: Bin[];
  architectures: Bin[];
  channels: Bin[];
  components: Bin[];
  hardware: Bin[];
};
type ProjectProps = { id: string };
const modes = ["desktop_bundled", "standalone_linux", "browser", "mobile"];
export const modesText: Record<string, string> = {
  desktop_bundled: "Desktop bundle",
  standalone_linux: "Standalone Linux",
  mobile: "Mobile",
  browser: "Browser",
};
export const systems: Record<string, string> = {
  darwin: "macOS",
  win32: "Windows",
  linux: "Linux",
  ios: "iOS",
  android: "Android",
};
export const hardware: Record<string, string> = {
  manufacturer: "Manufacturer",
  model: "Device model",
  cpuModel: "CPU model",
  cpuCores: "Logical cores",
  gpuModel: "GPU model",
  memoryGB: "Memory (GB)",
  diskFreeBucket: "Free disk space",
};
const toolGroups = [
  ["Shell", "powershell pwsh zsh bash fish"],
  ["Python", "python py pip uv poetry conda"],
  ["Node / JS", "node npm pnpm yarn bun deno"],
  ["Java / JVM", "java maven gradle"],
  ["Go / Rust / .NET", "go rustc cargo dotnet"],
  [
    "Package managers & utilities",
    "homebrew winget choco scoop apt dnf git docker gh kubectl",
  ],
];
function Refresh({ refresh, busy }: { refresh: () => void; busy: boolean }) {
  const { t } = useI18n();
  return (
    <IconButton label={t("Refresh")} onClick={refresh} disabled={busy}>
      <RefreshCw size={16} />
    </IconButton>
  );
}
function Distribution({
  title,
  rows,
  installations,
  total,
  onSelect,
}: {
  title: string;
  rows: Bin[];
  installations?: number;
  total: number;
  onSelect?: (row: Bin) => void;
}) {
  const { t } = useI18n();
  return (
    <section className="panel distribution">
      <header>
        <h3>{t(title)}</h3>
        <small>
          {installations == null
            ? t("Installations")
            : t("Reported by") +
              " " +
              integer(total) +
              " / " +
              integer(installations)}
        </small>
      </header>
      {rows.length === 0 ? (
        <EmptyState title="No data yet" />
      ) : (
        <div className="bin-list">
          {rows.map((row) => {
            const { key, value, devices } = row;
            const label = [systems[key] ?? key, t(modesText[value] ?? value)]
              .filter(Boolean)
              .join(" ");
            const body = (
              <>
                <span title={label}>{label}</span>
                <span className="bar-track">
                  <span style={{ width: (100 * devices) / total + "%" }} />
                </span>
                <b>{integer(devices)}</b>
                <small>{((100 * devices) / total).toFixed(1)}%</small>
              </>
            );
            return onSelect ? (
              <button
                type="button"
                className="bin bin-button"
                key={key + "-" + value}
                onClick={() => onSelect(row)}
              >
                {body}
              </button>
            ) : (
              <div className="bin" key={key + "-" + value}>
                {body}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

type Counts = {
  devices: number;
  events: number;
  fatal: number;
  feedback?: number;
  flags?: number;
  unresolved: number;
};
export function Overview({
  id,
  admin,
  navigate,
  openDevices,
}: ProjectProps & {
  admin: boolean;
  navigate: (
    tab:
      | "Devices"
      | "Environments"
      | "Daily trend"
      | "Issues"
      | "Feedback"
      | "Gradual rollout",
  ) => void;
  openDevices?: (filter: DeviceFilterState) => void;
}) {
  const { t } = useI18n();
  const q = useReport<Counts>("overview", id);
  const summary = useReport<Summary>("profiles/summary?days=7", id);
  const info = summary.data;
  const metrics = [
    ["Reporting installations", q.data?.devices, "Devices"],
    ["Error events", q.data?.events, "Issues"],
    ["Fatal events", q.data?.fatal, "Daily trend"],
    ["Unresolved fatal issues", q.data?.unresolved, "Issues"],
    ["Pending feedback", q.data?.feedback, "Feedback"],
    ["Live flags", q.data?.flags, "Gradual rollout"],
  ] as const;
  return (
    <>
      <header>
        <h2>{t("Project overview")}</h2>
        <Refresh
          busy={q.isFetching || summary.isFetching}
          refresh={() => {
            void q.refetch();
            void summary.refetch();
          }}
        />
      </header>
      <QueryFeedback query={q} />
      <QueryFeedback query={summary} />
      {q.data && (
        <div className="overview-metrics">
          {metrics.map(([label, n, target]) =>
            n === undefined || (!admin && target === "Feedback") ? null : (
              <button
                key={label}
                className="metric"
                onClick={() =>
                  target === "Devices" && openDevices
                    ? openDevices({ projectId: id, days: "7" })
                    : navigate(target)
                }
              >
                <span>
                  {t(label)}
                  <ArrowUpRight size={16} />
                </span>
                <strong>{integer(n)}</strong>
                <small>
                  {t(
                    target === "Feedback"
                      ? "All open feedback"
                      : target === "Gradual rollout"
                        ? "Live snapshot"
                        : label === "Unresolved fatal issues"
                          ? "Retained events"
                          : "Last 7 days",
                  )}
                </small>
              </button>
            ),
          )}
        </div>
      )}
      {info && (
        <div className="telemetry-grid">
          <Distribution
            title="App versions"
            rows={info.versions}
            total={info.devices}
          />
          <Distribution
            title="Operating system"
            rows={info.systems}
            total={info.devices}
          />
          <Distribution
            title="Deployment"
            rows={info.modes}
            total={info.devices}
          />
          <Distribution
            title="Release channel"
            rows={info.channels}
            total={info.devices}
          />
        </div>
      )}
    </>
  );
}

function Toolchains({
  id,
  params,
  total,
}: ProjectProps & { params: string; total: number }) {
  const { t } = useI18n();
  const q = useReport<Bin[]>("profiles/toolchains?" + params, id);
  if (!q.data || q.error) return <QueryFeedback query={q} />;
  if (!q.data.length)
    return (
      <section className="panel">
        <EmptyState title="No tools detected" />
      </section>
    );
  const entries = q.data;
  return (
    <section className="panel list-panel">
      <header>
        <h3>{t("Toolchains")}</h3>
        <small>
          {t("Missing versions include skipped and timed-out checks.")}
        </small>
      </header>
      <div className="table-wrap">
        <table className="tools-table">
          <thead>
            <tr>
              {[
                "Ecosystem",
                "Tool",
                "Detected",
                "Detection rate",
                "Versions by count",
              ].map((v) => (
                <th key={v}>{t(v)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {toolGroups.flatMap(([group, names]) =>
              names.split(" ").map((name) => {
                const rows = entries.filter((b) => b.key === name);
                if (!rows.length) return null;
                const devices = rows.reduce((a, b) => a + b.devices, 0);
                return (
                  <tr key={name}>
                    <td>{t(group)}</td>
                    <td>
                      <b>{name}</b>
                    </td>
                    <td>{integer(devices)}</td>
                    <td>
                      {total ? ((devices * 100) / total).toFixed(1) + "%" : "—"}
                    </td>
                    <td>
                      <span className="wrap">
                        {rows
                          .map(
                            (b) =>
                              (b.value === "other" ? t("Other") : b.value) +
                              " × " +
                              integer(b.devices),
                          )
                          .join(" · ")}
                      </span>
                    </td>
                  </tr>
                );
              }),
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
function Versions({ id, params }: ProjectProps & { params: string }) {
  const { t } = useI18n();
  const q = useReport<Bin[]>("profiles/versions?" + params, id);
  if (!q.data || q.error) return <QueryFeedback query={q} />;
  const days = [...new Set(q.data.map((row) => row.key))];
  return (
    <section className="panel list-panel">
      <header>
        <h3>{t("Daily adoption")}</h3>
        <small>
          {t("Last accepted version per installation each UTC day")}
        </small>
      </header>
      {!days.length ? (
        <EmptyState title="No data yet" />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t("UTC day")}</th>
                <th>{t("Installations")}</th>
                <th>{t("Versions by count")}</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day) => {
                const rows = q.data.filter((b) => b.key === day);
                return (
                  <tr key={day}>
                    <td>{day}</td>
                    <td>{integer(rows.reduce((a, b) => a + b.devices, 0))}</td>
                    <td>
                      <span className="wrap">
                        {rows
                          .map(
                            (b) =>
                              (b.value === "other" ? t("Other") : b.value) +
                              " × " +
                              integer(b.devices),
                          )
                          .join(" · ")}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function Environments({
  id,
  openDevices,
}: ProjectProps & {
  openDevices?: (filter: DeviceFilterState) => void;
}) {
  const { t } = useI18n();
  const [view, setView] = useState("Distribution");
  const [mode, setMode] = useState("");
  const [days, setDays] = useState("30");
  const params = new URLSearchParams({ days, deploymentMode: mode }).toString();
  const q = useReport<Summary>("profiles/summary?" + params, id);
  const info = q.data;
  return (
    <>
      <header className="telemetry-controls">
        <div className="actions">
          {["Distribution", "Toolchains", "Daily adoption"].map((key) => (
            <button
              key={key}
              aria-pressed={view === key}
              onClick={() => setView(key)}
            >
              {t(key)}
            </button>
          ))}
        </div>
        <div className="actions">
          <select
            aria-label={t("Deployment")}
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            <option value="">{t("All deployments")}</option>
            {modes.map((m) => (
              <option key={m} value={m}>
                {t(modesText[m])}
              </option>
            ))}
          </select>
          <select
            aria-label={t("Period")}
            value={days}
            onChange={(e) => setDays(e.target.value)}
          >
            {[7, 30, 90].map((d) => (
              <option key={d} value={d}>
                {t("Last " + d + " days")}
              </option>
            ))}
          </select>
        </div>
      </header>
      <QueryFeedback query={q} />
      {info && (
        <>
          <small>
            {t("Reporting installations")} · {integer(info.devices)}
          </small>
          {view === "Distribution" &&
            (info.devices ? (
              <div className="telemetry-grid">
                {(
                  [
                    ["App versions", info.versions],
                    ["Operating system", info.systems],
                    ["Architecture", info.architectures],
                    ["Deployment", info.modes],
                    ["Release channel", info.channels],
                    ["Components", info.components],
                  ] as const
                ).map(([title, rows]) => (
                  <Distribution
                    key={title}
                    title={title}
                    rows={rows}
                    total={info.devices}
                    onSelect={
                      openDevices
                        ? (row) => {
                            const base: DeviceFilterState = {
                              projectId: id,
                              days,
                              deploymentMode: mode || undefined,
                            };
                            if (title === "App versions") base.version = row.value;
                            else if (title === "Operating system") {
                              base.os = row.key;
                              base.osVersion = row.value;
                            } else if (title === "Architecture") base.arch = row.value;
                            else if (title === "Deployment") base.deploymentMode = row.value;
                            else if (title === "Release channel") base.channel = row.value;
                            else if (title === "Components" && row.key === "desktop") {
                              base.desktopVersion = row.value;
                            } else {
                              return;
                            }
                            openDevices(base);
                          }
                        : undefined
                    }
                  />
                ))}
                {Object.entries(hardware).map(([key, title]) => {
                  const rows = (info.hardware ?? [])
                    .filter((b) => b.key === key)
                    .map((b) => ({
                      ...b,
                      key: "",
                      value: b.value === "other" ? t("Other") : b.value,
                    }));
                  return (
                    <Distribution
                      key={key}
                      title={title}
                      rows={rows}
                      total={rows.reduce((sum, b) => sum + b.devices, 0)}
                      installations={info.devices}
                    />
                  );
                })}
              </div>
            ) : (
              <section className="panel">
                <EmptyState title="No environment reports yet" />
              </section>
            ))}
          {view === "Toolchains" && (
            <Toolchains id={id} total={info.devices} params={params} />
          )}
          {view === "Daily adoption" && <Versions id={id} params={params} />}
        </>
      )}
    </>
  );
}

const statusNames: Record<string, string> = {
  open: "Pending",
  triaged: "Triaged",
  planned: "Planned",
  resolved: "Resolved",
  closed: "Closed",
};
const categoryNames: Record<string, string> = {
  bug: "Bug",
  feature: "Feature request",
  experience: "Experience",
  performance: "Performance",
  other: "Other",
};
type Ticket = {
  feedbackId: string;
  category: string;
  content: string;
  createdAt: number;
  status: string;
  os?: string;
  version?: string;
};
type Snapshot = {
  version: string;
  os: string;
  osVersion: string;
  arch: string;
  deploymentMode: string;
  hardware?: Record<string, string | number>;
  eventIds?: string[];
};
type Detail = Ticket & {
  contact?: string;
  subject?: string;
  name?: string;
  context?: Snapshot;
};
type History = { actor: string; at: number; previous: string; status: string };

function FeedbackDetail({
  id,
  ticket,
  close,
  changed,
  openEvent,
}: ProjectProps & {
  ticket: string;
  close: () => void;
  changed: () => void;
  openEvent: (id: string) => void;
}) {
  const { t, locale } = useI18n();
  const path = "feedback/" + ticket;
  const q = useReport<Detail>(path, id);
  const history = useReport<History[]>(path + "/history", id);
  const [next, setNext] = useState("");
  const update = useMutation({
    mutationFn: (status: string) =>
      request("/admin/" + path, "PUT", { status }, id),
    onSuccess: async () => {
      changed();
      await Promise.all([q.refetch(), history.refetch()]);
      setNext("");
    },
  });
  const item = q.data;
  const c = item?.context;
  return (
    <ManagementDialog
      title="Feedback details"
      onClose={close}
      busy={update.isPending}
    >
      <QueryFeedback query={q} />
      {item && (
        <>
          <header>
            <span className="pill">{t(categoryNames[item.category])}</span>
            <small>{new Date(item.createdAt).toLocaleString(locale)}</small>
          </header>
          <div className="feedback-content">{item.content}</div>
          {item.contact && (
            <p className="feedback-contact">
              {t("Contact")} · {item.contact}
            </p>
          )}
          {item.subject && (
            <p className="feedback-contact">
              {t("Account")} ·{" "}
              {[item.name, item.subject].filter(Boolean).join(" · ")}
            </p>
          )}
          {c && (
            <section className="feedback-snapshot">
              <h4>{t("Shared snapshot")}</h4>
              <p>
                {[
                  c.version,
                  systems[c.os] + " " + c.osVersion,
                  c.arch,
                  t(modesText[c.deploymentMode]),
                ].join(" · ")}
              </p>
              <div className="snapshot-items">
                {Object.entries(c.hardware ?? {}).map(([name, version]) => (
                  <span key={name} className="pill">
                    {t(hardware[name])} · {version}
                  </span>
                ))}
              </div>
              {c.eventIds?.map((event) => (
                <button
                  className="event-link"
                  key={event}
                  onClick={() => openEvent(event)}
                >
                  <code>{event}</code>
                  <ArrowUpRight size={14} />
                </button>
              ))}
            </section>
          )}
          <header>
            <label>
              {t("Status")}{" "}
              <select
                aria-label={t("Feedback status")}
                disabled={update.isPending}
                value={next || item.status}
                onChange={(e) => setNext(e.target.value)}
              >
                {Object.entries(statusNames).map(([key, label]) => (
                  <option key={key} value={key}>
                    {t(label)}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="primary"
              disabled={update.isPending || !next || next === item.status}
              onClick={() => update.mutate(next)}
            >
              {t("Save")}
            </button>
          </header>
          {update.isError && <div role="alert">{t("Request failed")}</div>}
          <QueryFeedback query={history} />
          {!!history.data?.length && (
            <>
              <h4>{t("History")}</h4>
              {history.data.map((row, i) => (
                <div className="feedback-change" key={i}>
                  <small>
                    {new Date(row.at).toLocaleString(locale)} · {row.actor}
                  </small>
                  {t(statusNames[row.previous])}
                  <MoveRight size={14} />
                  {t(statusNames[row.status])}
                </div>
              ))}
            </>
          )}
        </>
      )}
    </ManagementDialog>
  );
}

export function Feedback({
  id,
  openEvent,
}: ProjectProps & { openEvent: (event: string) => void }) {
  const { t, locale } = useI18n();
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [ticket, setTicket] = useState("");
  const params = useDebouncedValue(
    new URLSearchParams({ ...filters, page: String(page) }).toString(),
  );
  const q = useReport<{ items: Ticket[]; total: number }>(
    "feedback?" + params,
    id,
  );
  function change(k: string, v: string) {
    const next = { ...filters };
    if (v) next[k] = v;
    else delete next[k];
    setFilters(next);
    setPage(1);
  }
  return (
    <section className="panel list-panel">
      <header className="telemetry-controls">
        <div className="actions">
          <input aria-label={t("Account")} placeholder={t("Account")} maxLength={64} value={filters.account || ""} onChange={e=>change("account", e.target.value)} />
          {(
            [
              ["category", "All categories", categoryNames],
              ["status", "All statuses", statusNames],
              ["os", "All systems", systems],
              ["deploymentMode", "All deployments", modesText],
            ] as const
          ).map(([key, title, options]) => (
            <select
              key={key}
              aria-label={t(title)}
              value={filters[key] || ""}
              onChange={(e) => change(key, e.target.value)}
            >
              <option value="">{t(title)}</option>
              {Object.entries(options).map(([k, v]) => (
                <option key={k} value={k}>
                  {t(v)}
                </option>
              ))}
            </select>
          ))}
          <input
            type="search"
            aria-label={t("Version")}
            placeholder={t("Version")}
            value={filters.version || ""}
            onChange={(e) => change("version", e.target.value)}
            maxLength={64}
          />
        </div>
        <Refresh refresh={q.refetch} busy={q.isFetching} />
      </header>
      <QueryFeedback query={q} />
      {q.data && (
        <>
          {!q.data.items.length ? (
            <EmptyState title="No matching feedback" />
          ) : (
            <div className="table-wrap">
              <table className="pinned-table">
                <thead>
                  <tr>
                    {[
                      "Submitted",
                      "Category",
                      "Feedback",
                      "Version",
                      "Operating system",
                      "Status",
                      "Actions",
                    ].map((label) => (
                      <th key={label}>{t(label)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {q.data.items.map((item) => (
                    <tr key={item.feedbackId}>
                      <td>{new Date(item.createdAt).toLocaleString(locale)}</td>
                      <td>{t(categoryNames[item.category])}</td>
                      <td>
                        <span className="wrap">{item.content}</span>
                      </td>
                      <td>{item.version || "—"}</td>
                      <td>{item.os ? systems[item.os] : "—"}</td>
                      <td>
                        <span
                          className={
                            "pill " +
                            (item.status === "open"
                              ? "Open"
                              : item.status === "resolved"
                                ? "Resolved"
                                : "")
                          }
                        >
                          {t(statusNames[item.status])}
                        </span>
                      </td>
                      <td>
                        <button onClick={() => setTicket(item.feedbackId)}>
                          {t("View details")}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <footer className="pagination">
            <span>
              {t("{count} records", { count: integer(q.data.total) })}
            </span>
            <IconButton
              label={t("Previous")}
              disabled={page <= 1 || q.isFetching}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft size={16} />
            </IconButton>
            {page} / {Math.max(1, Math.ceil(q.data.total / 20))}
            <IconButton
              label={t("Next")}
              disabled={page * 20 >= q.data.total || q.isFetching}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight size={16} />
            </IconButton>
          </footer>
        </>
      )}
      {ticket && (
        <FeedbackDetail
          id={id}
          ticket={ticket}
          close={() => setTicket("")}
          changed={() => void q.refetch()}
          openEvent={openEvent}
        />
      )}
    </section>
  );
}

type AuditItem = {
  seq: number;
  at: number;
  actor: string;
  action: string;
  targetType: string;
  targetId: string;
  detail: string;
};
const actions: Record<string, string> = {
  "member.created": "Reader added",
  "member.removed": "Reader removed",
  "password.changed": "Password changed",
  "project.created": "Project created",
  "project.paused": "Project paused",
  "project.resumed": "Project resumed",
  "token.issued": "Token issued",
  "token.rotated": "Token rotated",
  "feedback.status": "Feedback status updated",
  "rollout.save": "Draft saved",
  "rollout.delete": "Draft item deleted",
  "rollout.publish": "Snapshot published",
  "rollout.rollback": "Snapshot restored",
  "org.import": "Organization roster imported",
  "org.binding.revoked": "Installation binding revoked",
};
export function Audit() {
  const { t, locale } = useI18n();
  const [stack, setStack] = useState<number[]>([]);
  const q = useReport<{ items: AuditItem[]; more: boolean }>(
    "audit" + (stack.length ? "?before=" + stack[stack.length - 1] : ""),
  );
  return (
    <section className="panel list-panel">
      <header>
        <h3>{t("Administrative changes")}</h3>
        <Refresh busy={q.isFetching} refresh={q.refetch} />
      </header>
      <QueryFeedback query={q} />
      {q.data && (
        <>
          {!q.data.items.length ? (
            <EmptyState title="No changes yet" />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {["Time", "Operator", "Action", "Target", "Details"].map(
                      (s) => (
                        <th key={s}>{t(s)}</th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {q.data.items.map((row) => (
                    <tr key={row.seq}>
                      <td>{new Date(row.at).toLocaleString(locale)}</td>
                      <td>{row.actor}</td>
                      <td>{t(actions[row.action] ?? row.action)}</td>
                      <td>
                        <code className="wrap">{row.targetId}</code>
                      </td>
                      <td>
                        {row.action === "feedback.status"
                          ? row.detail
                              .split(" → ")
                              .map((k) => t(statusNames[k]))
                              .join(" → ")
                          : row.detail || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <footer className="pagination">
            <IconButton
              label={t("Previous")}
              disabled={!stack.length}
              onClick={() => setStack(stack.slice(0, -1))}
            >
              <ChevronLeft size={16} />
            </IconButton>
            {stack.length + 1}
            <IconButton
              label={t("Next")}
              disabled={!q.data.more}
              onClick={() => {
                const rows = q.data?.items;
                if (rows?.length)
                  setStack([...stack, rows[rows.length - 1].seq]);
              }}
            >
              <ChevronRight size={16} />
            </IconButton>
          </footer>
        </>
      )}
    </section>
  );
}
