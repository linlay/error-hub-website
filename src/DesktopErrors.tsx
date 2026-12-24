import { hardware, modesText } from "./Telemetry";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  IconButton,
  SearchField,
  CopyValueButton,
  ManagementDialog,
  EmptyState,
  StatusPill,
  MetricCard,
  QueryFeedback,
  dateTime,
  integer,
  useDebouncedValue,
} from "./components";
import { api as hub, APIError, request } from "./api";
import { useI18n } from "./i18n";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Maximize2,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type {
  DesktopErrorEvent,
  ReportAccount,
  DesktopErrorFilters,
  DesktopErrorPage,
  DesktopErrorStatus,
  Project,
  Change,
} from "./types";

const systems: Record<string, string> = {
  darwin: "macOS",
  win32: "Windows",
  linux: "Linux",
  ios: "iOS",
  android: "Android",
};
const hosts: Record<string, string> = {
  desktop: "Desktop",
  browser: "Browser",
  mobile: "Mobile",
  server: "Server",
};
const severities = { warning: "Warning", error: "Error", fatal: "Fatal" };
const statuses = {
  open: "Open issue",
  investigating: "Investigating",
  resolved: "Resolved",
  regressed: "Regressed",
};
const modules = [
  "startup",
  "shell",
  "identity",
  "services",
  "agent-platform",
  "agent-webclient",
  "work-panel",
  "browser-use",
  "plugins",
  "marketplace",
  "kanban",
  "tunnel",
  "updates",
  "conversation-share",
  "pet",
  "unknown",
];
const choices = [
  [
    "module",
    "All modules",
    Object.fromEntries(modules.map((name) => [name, name])),
  ],
  ["os", "All systems", systems],
  ["host", "All hosts", hosts],
  ["deploymentMode", "All deployments", modesText],
  [
    "authMode",
    "All identities",
    { anonymous: "Anonymous", authenticated: "Authenticated" },
  ],
  ["severity", "All severities", severities],
  ["status", "All statuses", statuses],
  [
    "days",
    "All retained",
    { "1": "Last 24 hours", "7": "Last 7 days", "30": "Last 30 days" },
  ],
] as const;
const editable = ["open", "investigating", "resolved"] as const;
const time = (ms: number) => dateTime(new Date(ms).toISOString());
const queryRoot = ["issues"];

function Trend({ trend }: Pick<DesktopErrorPage, "trend">) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const title = "Error events by day (UTC)";
  const chart = (compact: boolean) => (
    <ResponsiveContainer width="100%" height={compact ? 32 : 240}>
      <BarChart data={trend} margin={{ top: 2, right: 4, bottom: 0, left: 0 }}>
        <XAxis
          hide={compact}
          dataKey="day"
          tickFormatter={(day) => day.slice(5)}
          tickLine={false}
          axisLine={false}
        />
        <YAxis
          hide={compact}
          domain={[0, "dataMax"]}
          width={44}
          allowDecimals={false}
          axisLine={false}
          tickLine={false}
        />
        <Tooltip
          cursor={{ fill: "var(--color-neutral-soft)" }}
          isAnimationActive={false}
        />
        <Bar
          dataKey="events"
          name={t("Error events")}
          fill="var(--color-primary)"
          radius={[3, 3, 0, 0]}
          maxBarSize={compact ? 14 : 36}
          isAnimationActive={false}
        />
      </BarChart>
    </ResponsiveContainer>
  );
  return (
    <>
      <div className="metric error-trend">
        <header>
          <span>{t(title)}</span>
          <IconButton
            label={t("Expand chart")}
            disabled={!trend.length}
            onClick={() => setExpanded(true)}
          >
            <Maximize2 size={15} />
          </IconButton>
        </header>
        {trend.length ? chart(true) : <span className="no-trend">—</span>}
      </div>
      {expanded && (
        <ManagementDialog title={title} onClose={() => setExpanded(false)}>
          <div className="trend">{chart(false)}</div>
        </ManagementDialog>
      )}
    </>
  );
}

const filterNames = {
  module: "Module",
  os: "Operating system",
  authMode: "Identity",
  host: "Host",
  deploymentMode: "Deployment",
  version: "Version",
  status: "Status",
  severity: "Severity",
  days: "Period",
  deviceRef: "Device",
};

function AccountSearch({
  project,
  choose,
}: {
  project: string;
  choose: (account: ReportAccount) => void;
}) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const search = useDebouncedValue(text.trim());
  const ready = !!search && text.trim() === search;
  const results = useQuery({
    queryKey: [...queryRoot, project, "search", search],
    enabled: ready,
    gcTime: 0,
    queryFn: ({ signal }) =>
      request<ReportAccount[]>(
        "/admin/report-accounts/search",
        "POST",
        { search },
        project,
        signal,
      ),
  });
  return (
    <div className="account-search">
      <SearchField
        label={t("Search accounts")}
        value={text}
        onChange={setText}
      />
      {ready && (
        <>
          <QueryFeedback query={results} />
          {results.data && (
            <div className="account-matches">
              {results.data.length === 0 && (
                <small>{t("No matching results")}</small>
              )}
              {results.data.map((a) => (
                <button
                  key={a.ref}
                  onClick={() => {
                    setText("");
                    choose(a);
                  }}
                >
                  {a.name ? a.name + " · " : ""}
                  {a.subject}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function IssueFilters({
  input,
  filter,
  service,
  showHost,
  accountSearch,
  invalidVersion,
  invalidId,
  invalidDevice,
  refreshing,
  refresh,
}: {
  input: DesktopErrorFilters;
  filter: (value: DesktopErrorFilters) => void;
  service: boolean;
  showHost: boolean;
  accountSearch?: React.ReactNode;
  invalidVersion: boolean;
  invalidId: boolean;
  invalidDevice: boolean;
  refreshing: boolean;
  refresh: () => void;
}) {
  const { t } = useI18n();
  const [more, setMore] = useState(false);
  const count = Object.values(input).filter(Boolean).length;
  const controls = choices
    .filter(([key]) => (!service || key !== "authMode") && (showHost || key !== "host"))
    .map(([field, label, values]) => {
      const value = input[field] ?? "";
      const onChange = (v: string) => filter({ ...input, [field]: v });
      const freeText = service && field === "module";
      const text = freeText
        ? value
        : t((values as Record<string, string>)[value] || label);
      const control = freeText ? (
        <input
          key={field}
          type="search"
          placeholder={t(filterNames[field])}
          aria-label={t(filterNames[field])}
          title={value || t(filterNames[field])}
          value={value}
          onChange={(e) => onChange(e.target.value.trim())}
        />
      ) : (
        <select
          key={field}
          className={field}
          aria-label={t(label)}
          title={text}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{t(label)}</option>
          {Object.entries(values).map(([key, name]) => (
            <option key={key} value={key}>
              {t(name)}
            </option>
          ))}
        </select>
      );
      return {
        field,
        value,
        text,
        control,
        frequent:
          field === "authMode" || field === "severity" || field === "status",
      };
    });
  const fields = [
    ...controls,
    {
      field: "version" as const,
      text: input.version,
      value: input.version,
      frequent: true,
      control: (
        <input
          key="version"
          type="search"
          placeholder={t("Version")}
          aria-label={t("Version")}
          title={input.version || t("Version")}
          aria-invalid={invalidVersion}
          value={input.version || ""}
          onChange={(e) => filter({ ...input, version: e.target.value.trim() })}
        />
      ),
    },
    {
      field: "deviceRef" as const,
      text: input.deviceRef ? input.deviceRef.slice(0, 8) + "…" : "",
      value: input.deviceRef,
      frequent: false,
      control: (
        <input key="deviceRef" type="search" placeholder={t("Device")} aria-label={t("Device")} title={input.deviceRef || t("Device")} aria-invalid={invalidDevice} value={input.deviceRef || ""} onChange={(e) => filter({ ...input, deviceRef: e.target.value.trim().toLowerCase() })} />
      ),
    },
  ];
  return (
    <div className={"error-filters" + (more ? " expanded" : "")}>
      <SearchField
        label={t("Event ID")}
        placeholder={t("Search by event ID")}
        value={input.eventId || ""}
        invalid={invalidId}
        onChange={(v) => filter({ ...input, eventId: v.trim().toLowerCase() })}
      />
      <div className="frequent">
        {fields.filter((f) => f.frequent).map((f) => f.control)}
      </div>
      <button
        className="more"
        aria-label={t("More filters")}
        title={t("More filters")}
        aria-expanded={more}
        aria-pressed={more}
        onClick={() => setMore(!more)}
      >
        <SlidersHorizontal size={16} />
        <span>{t("More filters")}</span>
      </button>
      <IconButton
        label={t("Reset")}
        disabled={!count}
        onClick={() => filter({})}
      >
        <RotateCcw size={16} />
      </IconButton>
      <IconButton label={t("Refresh")} disabled={refreshing} onClick={refresh}>
        <RefreshCw size={16} />
      </IconButton>
      {more ? (
        <div className="additional">
          {fields.filter((f) => !f.frequent).map((f) => f.control)}
          {accountSearch}
        </div>
      ) : (
        fields.map(
          ({ field, value, text, frequent }) =>
            value && (
              <button
                key={field}
                className={"chip" + (frequent ? " mobile-only" : "")}
                aria-label={
                  t("Remove filter") +
                  " · " +
                  t(filterNames[field]) +
                  " · " +
                  text
                }
                onClick={() => filter({ ...input, [field]: "" })}
              >
                <span>
                  {t(filterNames[field])} · {text}
                </span>
                <X size={14} />
              </button>
            ),
        )
      )}
      {invalidId && (
        <span role="alert">{t("Enter a 32-digit hexadecimal event ID.")}</span>
      )}
      {invalidVersion && (
        <span role="alert">
          {t(service ? "Unknown version" : "Enter a version such as 0.5.89.")}
        </span>
      )}
      {invalidDevice && <span role="alert">{t("64 hexadecimal characters")}</span>}
    </div>
  );
}

function EventDetails({
  event,
  first,
  onFilterDevice,
}: {
  event: DesktopErrorEvent;
  first: boolean;
  onFilterDevice: (deviceRef: string) => void;
}) {
  const { t, locale } = useI18n();
  return (
    <details className="error-event" open={first}>
      <summary>
        {new Date(event.occurredAt).toLocaleString(locale)} · {event.version} ·{" "}
        {event.process && event.process + " · "}{event.errorType}
        {event.authMode !== "service" && (
          <span className="identity-label">
            {" "}
            {t(
              event.authMode === "authenticated"
                ? "Authenticated"
                : "Anonymous",
            )}
          </span>
        )}
      </summary>
      <dl className="event-fields">
        <div>
          <dt>{t("Event ID")}</dt>
          <dd>
            <code>{event.eventId}</code>{" "}
            <CopyValueButton label={t("Copy")} value={event.eventId} />
          </dd>
        </div>
        {event.deviceRef && <div><dt>{t("Device")}</dt><dd>
          <button className="event-link" title={t("Filter by device")} onClick={() => onFilterDevice(event.deviceRef!)}>
            <code>{event.deviceRef.slice(0, 12)}…</code>
          </button> <CopyValueButton label={t("Copy")} value={event.deviceRef} />
        </dd></div>}
        <div>
          <dt>{t("System / architecture")}</dt>
          <dd>
            {systems[event.os] || event.os}{event.osVersion && " " + event.osVersion}
            {event.arch && " · " + event.arch}
          </dd>
        </div>
        {event.buildId && (
          <div>
            <dt>{t("Build ID")}</dt>
            <dd>{event.buildId}</dd>
          </div>
        )}
        {event.deploymentMode && (
          <>
            <dt>{t("Deployment")}</dt>
            <dd>{t(modesText[event.deploymentMode])}</dd>
          </>
        )}
        {event.host && (
          <div>
            <dt>{t("Host")}</dt>
            <dd>{t(hosts[event.host])} {event.hostVersion}</dd>
          </div>
        )}
        {event.account && (
          <div>
            <dt>{t("Account")}</dt>
            <dd>
              {event.account.name && event.account.name + " · "}
              {event.account.subject}
            </dd>
          </div>
        )}
        <div>
          <dt>{t("Action")}</dt>
          <dd>{event.action}</dd>
        </div>
        <div>
          <dt>{t("Severity")}</dt>
          <dd>{t(severities[event.severity])}</dd>
        </div>
      </dl>
      {event.hardware && Object.keys(event.hardware).length > 0 && <div className="snapshot-items">
        {Object.entries(event.hardware).map(([k, v]) => <span key={k} className="pill">{t(hardware[k] ?? k)} · {v}</span>)}
      </div>}
      {event.message && <p className="notice">{event.message}</p>}
      <h4>{t("Call stack")}</h4>
      {event.frames.length ? (
        <ol>
          {event.frames.map((frame, i) => {
            const go = event.errorType === "GoError" || event.errorType === "GoPanic";
            return (
              <li key={i}>
                <code>
                  {t(go || event.authMode === "service" ? "File" : "Bundle")} · {frame.file}:{frame.line}
                  {!go && ":" + frame.column}
                </code>
              </li>
            );
          })}
        </ol>
      ) : (
        <p>{t("No script locations available.")}</p>
      )}
      {event.breadcrumbs.length > 0 && <h4>{t("Recent actions")}</h4>}
      {event.breadcrumbs.length > 0 && <p>{event.breadcrumbs.join(" → ")}</p>}
    </details>
  );
}

export function DesktopErrors({
  initialEventId,
  initialFilters,
  project,
  readOnly,
}: {
  project: Project;
  initialEventId?: string;
  initialFilters?: DesktopErrorFilters;
  readOnly: boolean;
}) {
  const userId = project.id;
  const service = project.kind === "service";
  const api = hub.issueAPI(project.id);
  const instances = service ? "Instances" : "Affected installations";
  const { t, locale } = useI18n();
  const client = useQueryClient();
  const [input, setInput] = useState<DesktopErrorFilters>(() => ({
    ...(initialFilters ?? {}),
    ...(initialEventId ? { eventId: initialEventId } : {}),
  }));
  const [page, setPage] = useState(1);
  const [id, setId] = useState("");
  const [allEvents, setAllEvents] = useState(false);
  const [account, setAccount] = useState<ReportAccount>();
  const [accountPage, setAccountPage] = useState(1);
  const [denied, setDenied] = useState(false);
  const filters = useDebouncedValue(input);
  const invalidVersion =
    !!input.version &&
    (service
      ? !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(input.version)
      : !/^\d{1,6}\.\d{1,6}\.\d{1,6}(-(alpha|beta|rc|canary|internal)\.\d{1,6})?$/.test(input.version));
  const invalidId = !!input.eventId && !/^[a-f0-9]{32}$/.test(input.eventId);
  const invalidDevice = !!input.deviceRef && !/^[a-f0-9]{64}$/.test(input.deviceRef);
  const ready = !denied && !invalidVersion && !invalidId && !invalidDevice && filters === input;
  function filter(next: DesktopErrorFilters) {
    if (!next.accountRef || next.authMode === "anonymous") {
      setAccount(undefined);
      if (next.accountRef) next = { ...next, accountRef: undefined };
    }
    setInput(next);
    setPage(1);
    setId("");
  }

  const list = useQuery({
    queryKey: [...queryRoot, userId, "list", filters, page],
    queryFn: ({ signal }) => api.desktopErrors(filters, page, signal),
    enabled: ready,
    gcTime: 0,
    staleTime: 0,
  });
  const detailFilters = allEvents ? {} : filters;
  const detail = useQuery({
    queryKey: [...queryRoot, userId, "detail", id, detailFilters],
    queryFn: ({ signal }) => api.desktopError(id, detailFilters, signal),
    enabled: ready && !!id,
    gcTime: 0,
    staleTime: 0,
  });
  const impacts = useQuery({
    queryKey: [
      ...queryRoot,
      userId,
      "accounts",
      id,
      detailFilters,
      accountPage,
    ],
    enabled:
      ready && !!id && !readOnly && !service && !!detail.data?.issue.accounts,
    gcTime: 0,
    queryFn: ({ signal }) =>
      api.accounts(id, detailFilters, accountPage, signal),
  });
  const history = useQuery({
    queryKey: [...queryRoot, userId, "history", id],
    enabled: !!id && ready,
    gcTime: 0,
    queryFn: ({ signal }) =>
      request<Change[]>(
        "/admin/issues/" + id + "/history",
        "GET",
        undefined,
        project.id,
        signal,
      ),
  });
  const update = useMutation({
    mutationFn: (status: Exclude<DesktopErrorStatus, "regressed">) =>
      api.updateDesktopError(id, status),
    onSuccess: async ({ status }) => {
      if (filters.status && filters.status !== status) setId("");
      await client.invalidateQueries({ queryKey: queryRoot });
    },
  });

  const rejected = [list.error, detail.error, impacts.error, update.error].some(
    (error) =>
      error instanceof APIError &&
      (error.status === 401 || error.status === 403),
  );
  useEffect(() => {
    if (!rejected) return;
    setDenied(true);
    setId("");
    client.removeQueries({ queryKey: queryRoot });
    void client.invalidateQueries({ queryKey: ["me"] });
  }, [client, rejected]);

  const data = ready ? list.data : undefined;
  useEffect(() => {
    if (data && !data.items.length && page > 1)
      setPage(Math.max(1, Math.ceil(data.total / data.pageSize)));
  }, [data, page]);
  if (denied || rejected)
    return (
      <section className="panel">
        <p role="alert">{t("Error report access denied.")}</p>
      </section>
    );

  const count = Object.values(input).filter(Boolean).length;
  const issue = detail.data?.issue;
  return (
    <section className="desktop-errors">
      <div className={"metrics-grid" + (service ? "" : " client-metrics")}>
        <MetricCard
          label={t("Error events")}
          value={data ? integer(data.summary.events) : "—"}
        />
        <MetricCard
          label={t("Distinct issues")}
          value={data ? integer(data.summary.issues) : "—"}
        />
        <MetricCard
          label={t(instances)}
          value={data ? integer(data.summary.devices) : "—"}
        />
        <MetricCard
          label={t("Fatal events")}
          value={data ? integer(data.summary.fatal) : "—"}
        />
        {!service && (
          <>
            <MetricCard
              label={t("Affected accounts")}
              value={data ? integer(data.summary.accounts) : "—"}
            />
            <div className="mobile-only">
              <MetricCard
                label={t("SSO events")}
                value={data ? integer(data.summary.authenticated) : "—"}
              />
            </div>
          </>
        )}
        <Trend trend={data?.trend ?? []} />
      </div>
      <div className="panel list-panel" aria-busy={list.isFetching}>
        <IssueFilters
          input={input}
          filter={filter}
          service={service}
          showHost={!!project.environment}
          accountSearch={
            !readOnly &&
            !service && (
              <AccountSearch
                project={project.id}
                choose={(a) => {
                  setAccount(a);
                  filter({
                    ...input,
                    accountRef: a.ref,
                    authMode: "authenticated",
                  });
                }}
              />
            )
          }
          invalidVersion={invalidVersion}
          invalidId={invalidId}
          invalidDevice={invalidDevice}
          refreshing={!ready || list.isFetching}
          refresh={() => client.invalidateQueries({ queryKey: queryRoot })}
        />
        {account && (
          <button
            className="chip"
            onClick={() => filter({ ...input, accountRef: undefined })}
          >
            {t("Account")} · {account.name || account.subject}
            <X size={14} />
          </button>
        )}
        {(input.from || input.to) && (
          <button
            className="chip"
            onClick={() => filter({ ...input, from: undefined, to: undefined })}
          >
            {t("Period")} ·{" "}
            {input.from ? new Date(Number(input.from)).toLocaleDateString(locale) : "…"} –{" "}
            {input.to ? new Date(Number(input.to) - 1).toLocaleDateString(locale) : "…"}
            <X size={14} />
          </button>
        )}
        {ready && <QueryFeedback query={list} />}
        {data &&
          (!data.total ? (
            <EmptyState
              title={
                count
                  ? "No errors match these filters."
                  : "Waiting for the first event"
              }
            />
          ) : (
            <>
              <div className="table-wrap">
                <table className="pinned-table">
                  <thead>
                    <tr>
                      <th>{t("Error type")}</th>
                      <th>{t("Module")}</th>
                      <th>{t("Last version")}</th>
                      <th>{t("Latest severity")}</th>
                      <th className="center">{t("Status")}</th>
                      <th className="numeric">
                        {t("Events")}
                        {!service && <div>{t("Anonymous")} / SSO</div>}
                      </th>
                      <th className="numeric">{t(instances)}</th>
                      {!service && (
                        <th className="numeric">{t("Affected accounts")}</th>
                      )}
                      <th>{t("Last seen")}</th>
                      <th>{t("Details")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <strong className="wrap">{row.code}</strong>
                          <div className="muted-cell wrap">{row.errorType}</div>
                        </td>
                        <td>
                          {row.module}
                          <div className="muted-cell">{row.action}</div>
                        </td>
                        <td>
                          {row.version}{row.host && " · " + t(hosts[row.host])}
                          <div className="muted-cell">
                            {systems[row.os] || row.os}
                          </div>
                        </td>
                        <td
                          className={
                            row.severity === "fatal" ? "error-text" : ""
                          }
                        >
                          {t(severities[row.severity])}
                        </td>
                        <td className="center">
                          <StatusPill label={statuses[row.status]} />
                        </td>
                        <td className="numeric">
                          {integer(row.events)}
                          {!service && (
                            <div className="muted-cell">
                              {integer(row.events - row.authenticated)} /{" "}
                              {integer(row.authenticated)}
                            </div>
                          )}
                        </td>
                        <td className="numeric">{integer(row.devices)}</td>
                        {!service && (
                          <td className="numeric">{integer(row.accounts)}</td>
                        )}
                        <td>{time(row.lastSeen)}</td>
                        <td>
                          <IconButton
                            label={t("View details")}
                            onClick={() => {
                              update.reset();
                              setAllEvents(false);
                              setAccountPage(1);
                              setId(row.id);
                            }}
                          >
                            <Eye size={16} />
                          </IconButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="pagination">
                <span>
                  {t("Distinct issues")} · {integer(data.total)}
                </span>
                <IconButton
                  label={t("Previous")}
                  disabled={page <= 1 || list.isFetching}
                  onClick={() => setPage(page - 1)}
                >
                  <ChevronLeft size={16} />
                </IconButton>
                {page} / {Math.ceil(data.total / data.pageSize)}
                <IconButton
                  label={t("Next")}
                  disabled={
                    page * data.pageSize >= data.total || list.isFetching
                  }
                  onClick={() => setPage(page + 1)}
                >
                  <ChevronRight size={16} />
                </IconButton>
              </div>
            </>
          ))}
      </div>
      {id && (
        <ManagementDialog
          title="Error details"
          busy={update.isPending}
          onClose={() => setId("")}
        >
          {count > 0 && (
            <label className="check">
              <input
                type="checkbox"
                checked={allEvents}
                disabled={update.isPending}
                onChange={(event) => {
                  setAccountPage(1);
                  setAllEvents(event.target.checked);
                }}
              />{" "}
              {t("Ignore filters for this issue")}
            </label>
          )}
          <QueryFeedback query={detail} />
          {issue && detail.data && (
            <>
              <h3>
                {project.name} · {issue.module} · {issue.code}
              </h3>
              <div className="muted-cell">
                {t("First seen")} {time(issue.firstSeen)} · {t("Last seen")}{" "}
                {time(issue.lastSeen)}
              </div>
              <div className="error-status-actions">
                <StatusPill label={statuses[issue.status]} />
                {!readOnly &&
                  editable.map((status) => (
                    <button
                      type="button"
                      key={status}
                      disabled={
                        issue.status === status ||
                        update.isPending ||
                        detail.isFetching
                      }
                      onClick={() => {
                        if (
                          status !== "resolved" ||
                          confirm(t("Mark the entire issue resolved?"))
                        )
                          update.mutate(status);
                      }}
                    >
                      {t(statuses[status])}
                    </button>
                  ))}
              </div>
              {!readOnly && (
                <p className="notice">
                  {t("All versions and platforms share this status.")}
                </p>
              )}
              <QueryFeedback query={history} />
              {!!history.data?.length && (
                <details>
                  <summary>
                    {t("Issue history")} · {history.data.length}
                  </summary>
                  {history.data.map((item, i) => (
                    <p key={i}>
                      {time(item.at)} · {item.actor} ·{" "}
                      {t(statuses[item.previous])} → {t(statuses[item.status])}
                    </p>
                  ))}
                </details>
              )}
              {!service && issue.accounts > 0 && (
                <section className="account-impact">
                  <h4>
                    {t("Affected accounts")} · {integer(issue.accounts)}
                  </h4>
                  {!readOnly && (
                    <>
                      <QueryFeedback query={impacts} />
                      {impacts.data && (
                        <>
                          {impacts.data.items.map((a) => (
                            <button
                              className="impact-row"
                              key={a.ref}
                              title={t("Filter by account")}
                              onClick={() => {
                                setAccount(a);
                                filter({
                                  ...detailFilters,
                                  accountRef: a.ref,
                                  authMode: "authenticated",
                                });
                              }}
                            >
                              <span>
                                <strong>{a.name || a.subject}</strong>
                                {a.name && <small>{a.subject}</small>}
                              </span>
                              <span>
                                {integer(a.events)} {t("Events")} ·{" "}
                                {time(a.lastSeen)}
                              </span>
                              <ChevronRight size={15} />
                            </button>
                          ))}
                          {impacts.data.total > impacts.data.pageSize && (
                            <div className="actions">
                              <IconButton
                                label={t("Previous page")}
                                disabled={accountPage === 1}
                                onClick={() => setAccountPage(accountPage - 1)}
                              >
                                <ChevronLeft size={16} />
                              </IconButton>
                              {accountPage} /{" "}
                              {Math.ceil(
                                impacts.data.total / impacts.data.pageSize,
                              )}
                              <IconButton
                                label={t("Next page")}
                                disabled={
                                  accountPage * impacts.data.pageSize >=
                                  impacts.data.total
                                }
                                onClick={() => setAccountPage(accountPage + 1)}
                              >
                                <ChevronRight size={16} />
                              </IconButton>
                            </div>
                          )}
                        </>
                      )}
                    </>
                  )}
                </section>
              )}
              {update.error && (
                <p role="alert" className="error-text">
                  {t("Could not update issue status.")}
                </p>
              )}
              <span className="muted-cell">
                {t("Showing {count} of {total} matching events.", {
                  count: detail.data.events.length,
                  total: issue.events,
                })}
              </span>
              {detail.data.events.map((event, index) => (
                <EventDetails
                  key={event.eventId}
                  event={event}
                  first={index === 0}
                  onFilterDevice={(deviceRef) => filter({ deviceRef })}
                />
              ))}
            </>
          )}
        </ManagementDialog>
      )}
    </section>
  );
}
