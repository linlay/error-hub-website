import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Grid2x2,
  RefreshCw,
  RotateCcw,
  Unlink,
  Upload,
} from "lucide-react";
import { request } from "./api";
import { useI18n } from "./i18n";
import {
  EmptyState,
  IconButton,
  ManagementDialog,
  QueryFeedback,
  SearchField,
  integer,
  useDebouncedValue,
} from "./components";
import { systems } from "./Telemetry";
import type { DeviceFilterState, HeatmapJump, Project } from "./types";

type DepartmentNode = {
  id: string;
  parentId: string;
  name: string;
  directUsers: number;
  subtreeUsers: number;
  activeUsers: number;
  updatedAt: number;
};

type UserDevice = {
  projectId: string;
  projectName: string;
  projectEnvironment: string;
  installationId: string;
  os: string;
  osVersion: string;
  version: string;
  desktopVersion: string;
  arch: string;
  deploymentMode: string;
  channel: string;
  lastSeen: number;
  boundAt: number;
};

type DirectoryUser = {
  id: string;
  name: string;
  departmentId: string;
  departmentName: string;
  ssoIssuer: string;
  ssoSubject: string;
  status: "active" | "inactive";
  matchedDevices: number;
  latestSeen?: number;
  devices: UserDevice[];
};

type DirectoryPage = {
  items: DirectoryUser[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    totalUsers: number;
    boundUsers: number;
    matchedDevices: number;
    usersWithoutProfile: number;
    unboundDevices: number;
    unmatchedBindings: number;
  };
};

type UserDetail = {
  id: string;
  name: string;
  departmentId: string;
  departmentName: string;
  ssoIssuer: string;
  ssoSubject: string;
  status: "active" | "inactive";
  history: {
    departmentId: string;
    departmentName: string;
    status: string;
    effectiveFrom: number;
    effectiveTo?: number;
  }[];
  bindings: {
    projectId: string;
    projectName: string;
    projectEnvironment: string;
    installationId: string;
    source: string;
    boundAt: number;
    unboundAt?: number;
    hasProfile: boolean;
    os?: string;
    osVersion?: string;
    version?: string;
    desktopVersion?: string;
    arch?: string;
    lastSeen?: number;
  }[];
};

type ImportError = {
  kind: string;
  line: number;
  field: string;
  message: string;
};

type ImportResult = {
  mode: "preview" | "commit";
  valid: boolean;
  committed: boolean;
  summary: {
    departmentsAdded: number;
    departmentsUpdated: number;
    departmentsUnchanged: number;
    usersAdded: number;
    usersUpdated: number;
    usersTransferred: number;
    usersDeactivated: number;
    usersReactivated: number;
    usersUnchanged: number;
  };
  errors: ImportError[];
};

const DEPT_TEMPLATE = `department_id,parent_id,name
D10,,研发中心
D11,D10,客户端组
D12,D10,平台组
D20,,产品设计`;

const USER_TEMPLATE = `user_id,name,department_id,sso_subject,status
U01,林青,D11,employee-01,active
U02,陈舟,D12,employee-02,active
U03,顾远,D20,employee-03,active`;

function flattenTree(items: DepartmentNode[]) {
  const byParent = new Map<string, DepartmentNode[]>();
  const byId = new Set(items.map((d) => d.id));
  for (const d of items) {
    const parent = d.parentId && byId.has(d.parentId) ? d.parentId : "";
    const list = byParent.get(parent) ?? [];
    list.push(d);
    byParent.set(parent, list);
  }
  const out: { node: DepartmentNode; depth: number }[] = [];
  const walk = (parent: string, depth: number) => {
    for (const node of byParent.get(parent) ?? []) {
      out.push({ node, depth });
      walk(node.id, depth + 1);
    }
  };
  walk("", 0);
  return out;
}

function downloadText(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function ImportDialog({
  configuredIssuer,
  onClose,
  onCommitted,
}: {
  configuredIssuer: string;
  onClose: () => void;
  onCommitted: () => void;
}) {
  const { t } = useI18n();
  const [deptsCsv, setDeptsCsv] = useState("");
  const [usersCsv, setUsersCsv] = useState("");
  const [preview, setPreview] = useState<ImportResult>();

  const run = useMutation({
    mutationFn: (mode: "preview" | "commit") =>
      request<ImportResult>("/admin/org/import", "POST", {
        mode,
        departmentsCsv: deptsCsv,
        usersCsv: usersCsv,
      }),
    onSuccess: (res) => {
      setPreview(res);
      if (res.committed) {
        onCommitted();
        onClose();
      }
    },
  });

  async function loadFile(file: File | undefined, setter: (v: string) => void) {
    if (!file) return;
    setter(await file.text());
    setPreview(undefined);
  }

  return (
    <ManagementDialog
      title="Import organization CSV"
      busy={run.isPending}
      onClose={onClose}
    >
      <div className="org-import-form">
        <small>
          {t(
            "UTF-8 CSV templates. Existing records omitted from the file are not deleted. Default SSO issuer: {issuer}",
            { issuer: configuredIssuer },
          )}
        </small>
        <div className="actions" style={{ justifyContent: "flex-start" }}>
          <button
            type="button"
            onClick={() => {
              setDeptsCsv(DEPT_TEMPLATE);
              setUsersCsv(USER_TEMPLATE);
              setPreview(undefined);
            }}
          >
            {t("Fill sample CSV")}
          </button>
          <button
            type="button"
            onClick={() => downloadText("departments-template.csv", DEPT_TEMPLATE)}
          >
            <Download size={14} />
            {t("Departments template")}
          </button>
          <button
            type="button"
            onClick={() => downloadText("users-template.csv", USER_TEMPLATE)}
          >
            <Download size={14} />
            {t("Users template")}
          </button>
        </div>

        <div className="csv-block">
          <div className="release-line">
            <span>{t("Departments CSV")}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              aria-label={t("Upload departments CSV")}
              onChange={(e) => void loadFile(e.target.files?.[0], setDeptsCsv)}
            />
          </div>
          <textarea
            aria-label={t("Departments CSV")}
            rows={4}
            placeholder={DEPT_TEMPLATE}
            value={deptsCsv}
            onChange={(e) => {
              setDeptsCsv(e.target.value);
              setPreview(undefined);
            }}
          />
        </div>

        <div className="csv-block">
          <div className="release-line">
            <span>{t("Users CSV")}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              aria-label={t("Upload users CSV")}
              onChange={(e) => void loadFile(e.target.files?.[0], setUsersCsv)}
            />
          </div>
          <textarea
            aria-label={t("Users CSV")}
            rows={5}
            placeholder={USER_TEMPLATE}
            value={usersCsv}
            onChange={(e) => {
              setUsersCsv(e.target.value);
              setPreview(undefined);
            }}
          />
        </div>

        {preview && (
          <div className="release-block" role="status">
            <strong>
              {preview.valid
                ? t("Validation passed — ready to commit")
                : t("Validation found errors")}
            </strong>
            <div className="summary-counters">
              <span>
                {t("Departments")}: +{preview.summary.departmentsAdded} / ~
                {preview.summary.departmentsUpdated} / =
                {preview.summary.departmentsUnchanged}
              </span>
              <span>
                {t("Users")}: +{preview.summary.usersAdded} / ~
                {preview.summary.usersUpdated} ({t("Transferred")}{" "}
                {preview.summary.usersTransferred}, {t("Deactivated")}{" "}
                {preview.summary.usersDeactivated}) / =
                {preview.summary.usersUnchanged}
              </span>
            </div>
            {preview.errors.length > 0 && (
              <div className="table-wrap" style={{ maxHeight: 180 }}>
                <table>
                  <thead>
                    <tr>
                      <th>{t("Type")}</th>
                      <th>{t("Line")}</th>
                      <th>{t("Field")}</th>
                      <th>{t("Reason")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.errors.map((err, i) => (
                      <tr key={i}>
                        <td>{err.kind}</td>
                        <td>{err.line}</td>
                        <td>
                          <code>{err.field}</code>
                        </td>
                        <td className="error-text">{err.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {run.isError && <div role="alert">{t("Request failed")}</div>}

        <div className="actions" style={{ justifyContent: "flex-end" }}>
          <button
            type="button"
            disabled={run.isPending || (!deptsCsv.trim() && !usersCsv.trim())}
            onClick={() => run.mutate("preview")}
          >
            {t("Preview & validate")}
          </button>
          <button
            type="button"
            className="primary"
            disabled={run.isPending || !preview?.valid}
            onClick={() => run.mutate("commit")}
          >
            <Upload size={15} />
            {t("Confirm import")}
          </button>
        </div>
      </div>
    </ManagementDialog>
  );
}

function UserDetailDialog({
  userId,
  onClose,
  onChanged,
  onOpenHeatmap,
}: {
  userId: string;
  onClose: () => void;
  onChanged: () => void;
  onOpenHeatmap: (jump: HeatmapJump) => void;
}) {
  const { t, locale } = useI18n();
  const q = useQuery({
    queryKey: ["org-user-detail", userId],
    queryFn: ({ signal }) =>
      request<UserDetail>(
        "/admin/org/users/" + encodeURIComponent(userId),
        "GET",
        undefined,
        undefined,
        signal,
      ),
  });
  const unbind = useMutation({
    mutationFn: (b: { projectId: string; installationId: string }) =>
      request(
        `/admin/org/bindings/${encodeURIComponent(b.projectId)}/${encodeURIComponent(b.installationId)}`,
        "DELETE",
      ),
    onSuccess: async () => {
      onChanged();
      await q.refetch();
    },
  });
  const item = q.data;
  return (
    <ManagementDialog
      title="User details"
      onClose={onClose}
      busy={unbind.isPending}
    >
      <QueryFeedback query={q} />
      {item && (
        <>
          <header className="telemetry-controls">
            <div>
              <h3>
                {item.name}{" "}
                <small>
                  ({item.id}) · {item.departmentName}
                </small>
              </h3>
              <small>
                SSO: <code>{item.ssoSubject}</code> ({item.ssoIssuer})
              </small>
            </div>
            <span className={"pill " + (item.status === "active" ? "Enabled" : "")}>
              {t(item.status === "active" ? "Active" : "Inactive")}
            </span>
          </header>

          <div className="actions" style={{ justifyContent: "flex-start" }}>
            <button
              onClick={() => {
                onClose();
                onOpenHeatmap({
                  scopeAll: true,
                  departmentId: item.departmentId,
                  userId: item.id,
                  userName: item.name,
                });
              }}
            >
              <Grid2x2 size={14} />
              {t("View usage heatmap")}
            </button>
          </div>

          <section className="feedback-snapshot">
            <h4>{t("Bound installations")}</h4>
            {item.bindings.length === 0 ? (
              <small>{t("No bound installations")}</small>
            ) : (
              item.bindings.map((b, i) => (
                <div className="release-line" key={i}>
                  <div>
                    <strong>
                      {b.projectName}
                      {b.projectEnvironment ? " · " + b.projectEnvironment : ""}
                    </strong>{" "}
                    <code>{b.installationId}</code>{" "}
                    {b.unboundAt ? (
                      <span className="pill">{t("Ended")}</span>
                    ) : (
                      <span className="pill Enabled">{t("Active")}</span>
                    )}
                    <div className="muted-cell">
                      {b.hasProfile
                        ? `${systems[b.os ?? ""] ?? b.os} ${b.osVersion} · ${b.desktopVersion || b.version} · ${b.arch}`
                        : t("No profile reported yet")}
                    </div>
                  </div>
                  {!b.unboundAt && (
                    <button
                      className="danger"
                      disabled={unbind.isPending}
                      onClick={() => {
                        if (confirm(t("Revoke this installation binding?"))) {
                          unbind.mutate({
                            projectId: b.projectId,
                            installationId: b.installationId,
                          });
                        }
                      }}
                    >
                      <Unlink size={14} />
                      {t("Revoke binding")}
                    </button>
                  )}
                </div>
              ))
            )}
          </section>

          <section className="feedback-snapshot">
            <h4>{t("Department history")}</h4>
            {item.history.map((h, i) => (
              <div className="release-line" key={i}>
                <span>
                  <strong>{h.departmentName}</strong> ({h.departmentId}) ·{" "}
                  {t(h.status === "active" ? "Active" : "Inactive")}
                </span>
                <small>
                  {new Date(h.effectiveFrom).toLocaleString(locale)} —{" "}
                  {h.effectiveTo
                    ? new Date(h.effectiveTo).toLocaleString(locale)
                    : t("Present")}
                </small>
              </div>
            ))}
          </section>
        </>
      )}
    </ManagementDialog>
  );
}

export function Organization({
  projects,
  initialFilter,
  initialUserId,
  importing,
  closeImport,
  onOpenDevices,
  onOpenHeatmap,
}: {
  projects: Project[];
  initialFilter?: DeviceFilterState;
  initialUserId?: string;
  importing: boolean;
  closeImport: () => void;
  onOpenDevices: (filter: DeviceFilterState) => void;
  onOpenHeatmap: (jump: HeatmapJump) => void;
}) {
  const { t } = useI18n();
  const [projectId, setProjectId] = useState(initialFilter?.projectId ?? "");
  const [departmentId, setDepartmentId] = useState(
    initialFilter?.departmentId ?? "",
  );
  const [includeSubtree, setIncludeSubtree] = useState(
    initialFilter?.includeSubtree ?? true,
  );
  const [search, setSearch] = useState(initialFilter?.userQuery ?? "");
  const [status, setStatus] = useState("");
  const [os, setOS] = useState(initialFilter?.os ?? "");
  const [osVersion, setOSVersion] = useState(initialFilter?.osVersion ?? "");
  const [desktopVersion, setDesktopVersion] = useState(
    initialFilter?.desktopVersion ?? "",
  );
  const [arch, setArch] = useState(initialFilter?.arch ?? "");
  const [days, setDays] = useState(initialFilter?.days ?? "");
  const [hasProfile, setHasProfile] = useState("");
  const [page, setPage] = useState(1);
  const [detailUser, setDetailUser] = useState(initialUserId ?? "");

  const debouncedSearch = useDebouncedValue(search.trim());
  const debouncedOSVer = useDebouncedValue(osVersion.trim());
  const debouncedDesktop = useDebouncedValue(desktopVersion.trim());

  const depts = useQuery({
    queryKey: ["org-departments"],
    queryFn: ({ signal }) =>
      request<{ configuredIssuer: string; items: DepartmentNode[] }>(
        "/admin/org/departments",
        "GET",
        undefined,
        undefined,
        signal,
      ),
  });

  const tree = useMemo(
    () => flattenTree(depts.data?.items ?? []),
    [depts.data?.items],
  );

  const params = new URLSearchParams();
  if (!projectId) params.set("scope", "all");
  if (departmentId) {
    params.set("departmentId", departmentId);
    params.set("includeSubtree", String(includeSubtree));
  }
  if (debouncedSearch) params.set("q", debouncedSearch);
  if (status) params.set("status", status);
  if (os) params.set("os", os);
  if (debouncedOSVer) params.set("osVersion", debouncedOSVer);
  if (debouncedDesktop) params.set("desktopVersion", debouncedDesktop);
  if (arch) params.set("arch", arch);
  if (days) params.set("days", days);
  if (hasProfile) params.set("hasProfile", hasProfile);
  params.set("page", String(page));
  params.set("pageSize", "20");

  const users = useQuery({
    queryKey: ["org-users", projectId || "all", params.toString()],
    queryFn: ({ signal }) =>
      request<DirectoryPage>(
        "/admin/org/users?" + params.toString(),
        "GET",
        undefined,
        projectId || undefined,
        signal,
      ),
  });

  const data = users.data;
  useEffect(() => {
    if (data && !data.items.length && page > 1) {
      setPage(Math.max(1, Math.ceil(data.total / data.pageSize)));
    }
  }, [data, page]);

  const hasFilters = Boolean(
    departmentId ||
      search ||
      status ||
      os ||
      osVersion ||
      desktopVersion ||
      arch ||
      days ||
      hasProfile,
  );

  function reset() {
    setDepartmentId("");
    setIncludeSubtree(true);
    setSearch("");
    setStatus("");
    setOS("");
    setOSVersion("");
    setDesktopVersion("");
    setArch("");
    setDays("");
    setHasProfile("");
    setPage(1);
  }

  return (
    <section className="org-layout">
      <aside className="panel org-tree">
        <header className="telemetry-controls">
          <h3>
            <Building2 size={15} style={{ display: "inline", marginRight: 6 }} />
            {t("Departments")}
          </h3>
          <label className="check">
            <input
              type="checkbox"
              checked={includeSubtree}
              onChange={(e) => {
                setIncludeSubtree(e.target.checked);
                setPage(1);
              }}
            />
            {t("Include sub-departments")}
          </label>
        </header>
        <div className="dept-list">
          <button
            className="dept-item"
            aria-pressed={!departmentId}
            onClick={() => {
              setDepartmentId("");
              setPage(1);
            }}
          >
            <span>{t("All departments")}</span>
          </button>
          {tree.map(({ node, depth }) => (
            <button
              key={node.id}
              className="dept-item"
              aria-pressed={departmentId === node.id}
              style={{ paddingLeft: 10 + depth * 14 }}
              onClick={() => {
                setDepartmentId(node.id);
                setPage(1);
              }}
            >
              <span>{node.name}</span>
              <small>
                {includeSubtree ? node.subtreeUsers : node.directUsers}
              </small>
            </button>
          ))}
        </div>
      </aside>

      <div className="org-main">
        <div className="panel device-filters">
          <div className="device-filter-row">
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
                </option>
              ))}
            </select>
            <SearchField
              label={t("Search user or department")}
              placeholder={t("Name, user ID, SSO subject, department")}
              value={search}
              onChange={(v) => {
                setSearch(v);
                setPage(1);
              }}
            />
            <select
              aria-label={t("Status")}
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t("All statuses")}</option>
              <option value="active">{t("Active")}</option>
              <option value="inactive">{t("Inactive")}</option>
            </select>
            <select
              aria-label={t("Operating system")}
              value={os}
              onChange={(e) => {
                setOS(e.target.value);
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
              aria-label={t("OS version")}
              placeholder={t("OS version (prefix)")}
              value={osVersion}
              onChange={(e) => {
                setOSVersion(e.target.value);
                setPage(1);
              }}
            />
            <input
              type="search"
              aria-label={t("Desktop version")}
              placeholder={t("Desktop version")}
              value={desktopVersion}
              onChange={(e) => {
                setDesktopVersion(e.target.value);
                setPage(1);
              }}
            />
            <select
              aria-label={t("Architecture")}
              value={arch}
              onChange={(e) => {
                setArch(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t("All architectures")}</option>
              {["arm64", "x64", "amd64", "unknown"].map((a) => (
                <option key={a} value={a}>
                  {a.toUpperCase()}
                </option>
              ))}
            </select>
            <select
              aria-label={t("Last reported")}
              value={days}
              onChange={(e) => {
                setDays(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t("All retained")}</option>
              <option value="1">{t("Last 24 hours")}</option>
              <option value="7">{t("Last 7 days")}</option>
              <option value="30">{t("Last 30 days")}</option>
              <option value="90">{t("Last 90 days")}</option>
            </select>
            <select
              aria-label={t("Profile coverage")}
              value={hasProfile}
              onChange={(e) => {
                setHasProfile(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t("All roster members")}</option>
              <option value="yes">{t("With reported profile")}</option>
              <option value="no">{t("Without reported profile")}</option>
            </select>
            <IconButton label={t("Reset")} disabled={!hasFilters} onClick={reset}>
              <RotateCcw size={16} />
            </IconButton>
            <IconButton
              label={t("Refresh")}
              disabled={users.isFetching}
              onClick={() => {
                void depts.refetch();
                void users.refetch();
              }}
            >
              <RefreshCw size={16} />
            </IconButton>
          </div>
        </div>

        {data && (
          <div className="panel telemetry-controls">
            <div className="summary-counters">
              <span>
                <b>{integer(data.summary.totalUsers)}</b> {t("Members")}
              </span>
              <span>
                <b>{integer(data.summary.boundUsers)}</b> {t("Bound users")}
              </span>
              <span>
                <b>{integer(data.summary.matchedDevices)}</b>{" "}
                {t("Bound installations")}
              </span>
              <span>
                <b>{integer(data.summary.usersWithoutProfile)}</b>{" "}
                {t("Without profile")}
              </span>
              <button
                className="link-button"
                onClick={() =>
                  onOpenDevices({
                    projectId: projectId || undefined,
                    scopeAll: !projectId,
                    binding: "unbound",
                  })
                }
              >
                <b>{integer(data.summary.unboundDevices)}</b>{" "}
                {t("Unbound installations")}
              </button>
              {data.summary.unmatchedBindings > 0 && (
                <button
                  className="link-button"
                  onClick={() =>
                    onOpenDevices({
                      projectId: projectId || undefined,
                      scopeAll: !projectId,
                      binding: "unmatched",
                    })
                  }
                >
                  <b>{integer(data.summary.unmatchedBindings)}</b>{" "}
                  {t("Unmatched SSO")}
                </button>
              )}
            </div>
            <button
              onClick={() =>
                onOpenHeatmap({
                  projectId: projectId || undefined,
                  scopeAll: !projectId,
                  departmentId: departmentId || undefined,
                  includeSubtree,
                  os: os || undefined,
                  osVersion: osVersion || undefined,
                  desktopVersion: desktopVersion || undefined,
                  arch: arch || undefined,
                })
              }
            >
              <Grid2x2 size={15} />
              {t("View usage heatmap")}
            </button>
          </div>
        )}

        <section className="panel list-panel" aria-busy={users.isFetching}>
          <QueryFeedback query={users} />
          {data &&
            (!data.items.length ? (
              <EmptyState
                title={
                  hasFilters
                    ? "No matching organization members"
                    : "No organization roster imported yet"
                }
              />
            ) : (
              <>
                <div className="table-wrap">
                  <table className="pinned-table">
                    <thead>
                      <tr>
                        <th>{t("Name")}</th>
                        <th>{t("User ID")}</th>
                        <th>{t("Department")}</th>
                        <th>{t("Status")}</th>
                        <th className="numeric">{t("Matching installations")}</th>
                        <th>{t("OS & version")}</th>
                        <th>{t("Desktop version")}</th>
                        <th>{t("Actions")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.map((u) => (
                        <tr key={u.id}>
                          <td>
                            <button
                              className="link-button"
                              onClick={() => setDetailUser(u.id)}
                            >
                              <strong>{u.name}</strong>
                              <span className="muted-cell">{u.ssoSubject}</span>
                            </button>
                          </td>
                          <td>
                            <code>{u.id}</code>
                          </td>
                          <td>{u.departmentName}</td>
                          <td>
                            <span
                              className={
                                "pill " + (u.status === "active" ? "Enabled" : "")
                              }
                            >
                              {t(u.status === "active" ? "Active" : "Inactive")}
                            </span>
                          </td>
                          <td className="numeric">{integer(u.matchedDevices)}</td>
                          <td>
                            {u.devices.length ? (
                              u.devices.map((d) => (
                                <div key={d.projectId + ":" + d.installationId}>
                                  {systems[d.os] ?? d.os} {d.osVersion}
                                </div>
                              ))
                            ) : (
                              <span className="muted-cell">—</span>
                            )}
                          </td>
                          <td>
                            {u.devices.length ? (
                              u.devices.map((d) => (
                                <div key={d.projectId + ":" + d.installationId}>
                                  {d.desktopVersion || d.version || "—"}
                                </div>
                              ))
                            ) : (
                              <span className="muted-cell">—</span>
                            )}
                          </td>
                          <td>
                            <IconButton
                              label={t("View details")}
                              onClick={() => setDetailUser(u.id)}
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
                  <IconButton
                    label={t("Previous")}
                    disabled={page <= 1 || users.isFetching}
                    onClick={() => setPage(page - 1)}
                  >
                    <ChevronLeft size={16} />
                  </IconButton>
                  {page} / {Math.max(1, Math.ceil(data.total / data.pageSize))}
                  <IconButton
                    label={t("Next")}
                    disabled={page * data.pageSize >= data.total || users.isFetching}
                    onClick={() => setPage(page + 1)}
                  >
                    <ChevronRight size={16} />
                  </IconButton>
                </footer>
              </>
            ))}
        </section>
      </div>

      {importing && (
        <ImportDialog
          configuredIssuer={depts.data?.configuredIssuer ?? "default"}
          onClose={closeImport}
          onCommitted={() => {
            void depts.refetch();
            void users.refetch();
          }}
        />
      )}

      {detailUser && (
        <UserDetailDialog
          userId={detailUser}
          onClose={() => setDetailUser("")}
          onChanged={() => void users.refetch()}
          onOpenHeatmap={onOpenHeatmap}
        />
      )}
    </section>
  );
}
