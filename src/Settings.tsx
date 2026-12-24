import { useState, type FormEvent } from "react";
import {
  Monitor,
  Server,
  Plus,
  PauseCircle,
  PlayCircle,
  Activity,
  RefreshCw,
  UserMinus,
  ChevronRight,
  KeyRound,
  Code2,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { APIError, request } from "./api";
import { useI18n } from "./i18n";
import {
  CopyValueButton,
  ManagementDialog,
  QueryFeedback,
  StatusPill,
  EmptyState,
  IconButton,
  SearchField,
} from "./components";
import type { Project, User } from "./types";

type Connection = { project: Project; token: string };
const formValues = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >;
};
export function CreateProject({
  close,
  created,
}: {
  close: () => void;
  created: (c: Connection) => void;
}) {
  const { t } = useI18n();
  const [kind, setKind] = useState("client");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    const v = formValues(e);
    setBusy(true);
    try {
      created(
        await request<Connection>("/admin/projects", "POST", {
          ...v,
          kind,
        }),
      );
    } catch (e) {
      setError(
        e instanceof APIError && e.status === 409
          ? "Name and environment already in use."
          : "Request failed",
      );
      setBusy(false);
    }
  }
  return (
    <ManagementDialog title="New project" onClose={close} busy={busy}>
      <form onSubmit={submit}>
        <label>
          {t("Name")}
          <input
            required
            maxLength={48}
            name="name"
            placeholder={kind === "client" ? "Desktop" : "api-server"}
            autoFocus
          />
        </label>
        <label>
          {t("Environment")}
          <input
            name="environment"
            defaultValue="production"
            pattern="[a-z0-9][a-z0-9_\-]{0,31}"
            required
          />
          <small>{t("Use a short lowercase environment name.")}</small>
        </label>
        <label>
          {t("Type")}
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="client">{t("Client")}</option>
            <option value="service">{t("Service")}</option>
          </select>
        </label>
        {error && <div role="alert">{t(error)}</div>}
        <button className="primary" disabled={busy}>
          {t("Create project")}
        </button>
      </form>
    </ManagementDialog>
  );
}
function CodeLine({ label, value }: { label: string; value: string }) {
  const { t } = useI18n();
  return (
    <div>
      <h4>{label}</h4>
      <div className="snippet">
        <code>{value}</code>
        <CopyValueButton label={t("Copy") + " " + label} value={value} />
      </div>
    </div>
  );
}
export function Connect({
  item,
  close,
  open,
}: {
  item: Connection;
  close: () => void;
  open: (id: string) => void;
}) {
  const { project: p, token } = item;
  const { t } = useI18n();
  const client = p.kind === "client";
  const [kind, setKind] = useState("events");
  const key = useQuery({
    queryKey: ["rollout-key", p.id],
    enabled: kind === "rollout",
    queryFn: ({ signal }) =>
      request<{ publicKey: string | null }>(
        "/admin/rollout/key",
        "GET",
        undefined,
        p.id,
        signal,
      ),
  });
  const url = location.origin + "/api/v1/" + kind;
  const fixed = client && !p.environment;
  const projectId = fixed ? p.name : p.id;
  const payload = {
    eventId: "00000000000000000000000000000001",
    occurredAt: Date.now(),
    ...(fixed
      ? { version: "1.0.0", buildId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", os: p.name==="mobile"?"ios":"darwin", arch: "arm64",
          deploymentMode:p.name==="mobile"?"mobile":"desktop_bundled",
          process:p.name==="mobile"?"react-native":p.name==="platform"?"service":p.name==="webclient"?"webclient":"main" }
      : {
          app: { version: "1.0.0", buildId: "unknown" },
          runtime: client
            ? { host: "desktop", os: "darwin", arch: "arm64", process: "main" }
            : {
                host: "server",
                os: "linux",
                arch: "amd64",
                process: "service",
              },
          breadcrumbs: [],
        }),
    error: {
      severity: "error",
      type: fixed && p.name === "platform" ? "GoError" : "Error",
      frames: [],
      ...(fixed && p.name === "platform"
        ? {
            module: "agent-platform",
            action: "persist-run",
            code: "RUN_PERSIST_FAILED",
          }
        : fixed && p.name==="mobile" ? {
            module:"shell",action:"execute",code:"UNHANDLED_REJECTION",
          }
        : fixed && p.name === "webclient"
          ? {
              module: "agent-webclient",
              action: "render",
              code: "RENDER_FAILED",
            }
          : client
            ? {
                module: "updates",
                action: "verify-package",
                code: "UPDATE_CHECKSUM_MISMATCH",
              }
            : {
                module: "worker",
                action: "execute",
                code: "TASK_FAILED",
                message: "Queue timeout",
              }),
    },
  };
  const environment = client
    ? fixed && p.name === "mobile"
      ? {
          deploymentMode: "mobile",
          os: "ios",
          osVersion: "18.1",
          arch: "arm64",
        }
      : {
          deploymentMode: "desktop_bundled",
          os: "darwin",
          osVersion: "15.3.1",
          arch: "arm64",
          toolchains: { zsh: "5.9", node: "22.12.0" },
        }
    : {
        deploymentMode: "standalone_linux",
        os: "linux",
        osVersion: "ubuntu-24.04",
        arch: "amd64",
      };
  const data =
    kind === "rollout"
      ? {
          deploymentMode: environment.deploymentMode,
          version: "1.0.0",
          os: environment.os,
          arch: environment.arch,
          channel: "stable",
        }
      : kind === "usage"
        ? {
            day: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
            deploymentMode: environment.deploymentMode,
            os: environment.os,
            version: "1.0.0",
            launches: 1,
            durationBucket: "5-30m",
            modules: { "work-panel": 1 },
          }
        : kind === "profile"
          ? { version: "1.0.0", channel: "stable", ...environment }
          : kind === "feedback"
            ? {
                feedbackId: "00000000000000000000000000000010",
                category: "feature",
                content: "Example feedback",
              }
            : kind === "org/binding"
              ? { consent: true }
              : kind === "org/usage"
                ? {
                    batchId: "00000000000000000000000000000001",
                    day: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
                    deploymentMode: environment.deploymentMode,
                    version: "1.0.0",
                    desktopVersion: "1.0.0",
                    os: environment.os,
                    osVersion: environment.osVersion,
                    arch: environment.arch,
                    supportedFeatures: ["work-panel", "kanban", "browser-use"],
                    features: { "work-panel": 5, kanban: 0, "browser-use": 2 },
                  }
                : payload;
  const example =
    `curl -i -X POST '${url}' -H 'Content-Type: application/json' -H 'X-Project-ID: ${projectId}' ` +
    (kind === "feedback" && !fixed ? "" : `-H 'X-${client ? "Device" : "Instance"}-ID: 00000000000000000000000000000002' `) +
    (client
      ? kind.startsWith("org/")
        ? '-H "Authorization: Bearer $SSO_ACCESS_TOKEN" '
        : ""
      : '-H "Authorization: Bearer $ERROR_HUB_TOKEN" ') +
    "--data-binary '" +
    JSON.stringify(data) +
    "'";
  return (
    <ManagementDialog title="Connect" onClose={close}>
      <h3>
        {p.name}
        {p.environment && " · " + p.environment}
      </h3>
      {!!token && (
        <div className="secret">
          <CodeLine label={t("New token, visible only once")} value={token} />
        </div>
      )}
      <div className="actions">
        {[
          ["events", "Issues"],
          ["profile", "Environment report"],
          ["usage", "Daily usage"],
          ["rollout", "Gradual rollout"],
          ...(client
            ? [
                ["feedback", "Feedback"],
                ["org/binding", "SSO binding"],
                ["org/usage", "Department usage"],
              ]
            : []),
        ].map(([id, label]) => (
          <button
            key={id}
            aria-pressed={kind === id}
            onClick={() => setKind(id)}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <CodeLine label={t("Collector URL")} value={url} />
      <CodeLine label="X-Project-ID" value={projectId} />
      <p>
        {t(
          kind === "rollout"
            ? "Verify signedPayload with the pinned public key before reading decisions."
            : kind === "usage"
              ? "Send the final totals once per completed UTC day. Reuse the same ID on retry."
              : kind === "feedback"
                ? "Send only user-entered text unless the user opts to share a snapshot."
                : kind === "profile" && client
                  ? "Only include detected versions. Omit missing tools."
                  : client
                    ? "Use the SSO access token for signed-in clients. Omit Authorization for anonymous events."
                    : p.tokenPending
                      ? "Get the first token in Projects before sending events."
                      : "Use a service token in the Authorization header.",
        )}
      </p>
      {kind === "rollout" && (
        <>
          <QueryFeedback query={key} />
          {key.data &&
            (key.data.publicKey ? (
              <CodeLine
                label={t("Verification key")}
                value={key.data.publicKey}
              />
            ) : (
              <small>
                {t(
                  "Set TELEMETRY_SIGNING_KEY to enable publication and client access.",
                )}
              </small>
            ))}
        </>
      )}
      <CodeLine label={t("Connection example")} value={example} />
      {kind === "events" && (
        <small>
          {t(
            "Replace the sample IDs and timestamp before sending. Retries reuse the same event ID.",
          )}
        </small>
      )}
      <button
        className="primary"
        onClick={() => {
          close();
          open(p.id);
        }}
      >
        {t("Go to issues")}
        <ChevronRight size={16} />
      </button>
    </ManagementDialog>
  );
}
export function Projects({
  projects,
  refresh,
  connect,
  open,
}: {
  projects: Project[];
  refresh: () => void;
  connect: (c: Connection) => void;
  open: (id: string) => void;
}) {
  const { t } = useI18n();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function update(
    p: Project,
    changes: { enabled?: boolean; rotate?: boolean; issueToken?: boolean },
  ) {
    if (
      changes.rotate &&
      !confirm(t("Rotate and invalidate the previous token?"))
    )
      return;
    if (
      changes.enabled === false &&
      !confirm(t("Pause collection for this project?"))
    )
      return;
    setBusy(true);
    setError("");
    try {
      const updated = await request<Connection>(
        "/admin/projects/" + p.id,
        "PUT",
        changes,
      );
      if (updated.token) connect(updated);
      refresh();
    } catch (e) {
      if (changes.issueToken && e instanceof APIError && e.status === 409) {
        setError("Token already issued. Rotate it if lost.");
        refresh();
      } else {
        setError("Request failed");
      }
    } finally {
      setBusy(false);
    }
  }
  const [query, setQuery] = useState("");
  const visible = projects.filter((p) => matches(query, p.name, p.environment));
  return (
    <section className="panel list-panel">
      <header>
        <SearchField
          label={t("Search projects")}
          value={query}
          onChange={setQuery}
        />
        <IconButton label={t("Refresh")} onClick={refresh}>
          <RefreshCw size={16} />
        </IconButton>
      </header>
      {error && <div role="alert">{t(error)}</div>}
      {visible.length ? (
        <div className="table-wrap">
          <table className="pinned-table project-table">
            <thead>
              <tr>
                <th>{t("Project")}</th>
                <th>{t("Environment")}</th>
                <th>{t("Type")}</th>
                <th className="center">{t("Status")}</th>
                <th className="center">{t("Collection settings")}</th>
                <th>{t("Actions")}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong className="wrap">{p.name}</strong>
                  </td>
                  <td>{p.environment || "—"}</td>
                  <td>
                    <span className="source">
                      {p.kind === "service" ? (
                        <>
                          <Server size={16} />
                          {t("Service")}
                        </>
                      ) : (
                        <>
                          <Monitor size={16} />
                          {t("Client")}
                        </>
                      )}
                    </span>
                  </td>
                  <td className="center">
                    <StatusPill
                      label={
                        !p.enabled
                          ? "Paused"
                          : p.tokenPending
                            ? "Token pending"
                            : "Enabled"
                      }
                    />
                  </td>
                  <td className="center">
                    {p.kind === "service" ? (
                      <button
                        disabled={busy}
                        onClick={() =>
                          update(
                            p,
                            p.tokenPending
                              ? { issueToken: true }
                              : { rotate: true },
                          )
                        }
                      >
                        <KeyRound size={15} />
                        {t(p.tokenPending ? "Get first token" : "Rotate token")}
                      </button>
                    ) : (
                      <span className="muted-cell">{t("Anonymous / SSO")}</span>
                    )}
                  </td>
                  <td>
                    <div className="actions">
                      <IconButton
                        label={t("Connect")}
                        onClick={() => connect({ project: p, token: "" })}
                      >
                        <Code2 size={16} />
                      </IconButton>
                      <IconButton
                        label={t(p.enabled ? "Pause" : "Resume")}
                        disabled={busy}
                        onClick={() => update(p, { enabled: !p.enabled })}
                      >
                        {p.enabled ? (
                          <PauseCircle size={16} />
                        ) : (
                          <PlayCircle size={16} />
                        )}
                      </IconButton>
                      <IconButton
                        label={t("Go to issues")}
                        onClick={() => open(p.id)}
                      >
                        <Activity size={16} />
                      </IconButton>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title="No matching results" />
      )}
      <div className="pagination">
        {t(visible.length === 1 ? "1 record" : "{count} records", {
          count: visible.length,
        })}
      </div>
    </section>
  );
}

function matches(query: string, ...fields: string[]) {
  return fields.join(" ").toLowerCase().includes(query.trim().toLowerCase());
}

export function Members({
  projects,
  adding,
  close,
}: {
  projects: Project[];
  adding: boolean;
  close: () => void;
}) {
  const { t } = useI18n();
  const users = useQuery({
    queryKey: ["users"],
    queryFn: () => request<User[]>("/admin/users"),
  });
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function change(e: FormEvent<HTMLFormElement> | string) {
    if (
      typeof e === "string" &&
      !confirm(t("Remove this user and revoke all sessions?"))
    )
      return;
    setBusy(true);
    setError("");
    try {
      if (typeof e === "string")
        await request("/admin/users/" + encodeURIComponent(e), "DELETE");
      else await request("/admin/users", "POST", formValues(e));
      close();
      if (typeof e !== "string") setQuery("");
      await users.refetch();
    } catch {
      setError("Username or password does not meet requirements.");
    } finally {
      setBusy(false);
    }
  }
  const visible = users.data
    ?.map((user) => ({
      user,
      project: projects.find((p) => user.project === p.id),
    }))
    .filter(({ user, project }) =>
      matches(
        query,
        user.username,
        project?.name ?? "",
        project?.environment ?? "",
      ),
    );
  return (
    <section className="panel list-panel">
      <header>
        <SearchField
          label={t("Search readers")}
          value={query}
          onChange={setQuery}
        />
        <IconButton
          label={t("Refresh")}
          disabled={users.isFetching}
          onClick={() => users.refetch()}
        >
          <RefreshCw size={16} />
        </IconButton>
      </header>
      <QueryFeedback query={users} />
      {!adding && error && <div role="alert">{t(error)}</div>}
      {visible &&
        (visible.length ? (
          <div className="table-wrap">
            <table className="pinned-table">
              <thead>
                <tr>
                  <th>{t("Username")}</th>
                  <th>{t("Project")}</th>
                  <th>{t("Environment")}</th>
                  <th>{t("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(({ user, project }) => (
                  <tr key={user.username}>
                    <td>
                      <strong className="wrap">{user.username}</strong>
                    </td>
                    <td>
                      <span className="wrap">{project?.name ?? "—"}</span>
                    </td>
                    <td>{project?.environment || "—"}</td>
                    <td>
                      <IconButton
                        label={t("Revoke")}
                        className="danger"
                        disabled={busy}
                        onClick={() => change(user.username)}
                      >
                        <UserMinus size={16} />
                      </IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title={users.data?.length ? "No matching results" : "No readers"}
          />
        ))}
      {visible && (
        <div className="pagination">
          {t(visible.length === 1 ? "1 record" : "{count} records", {
            count: visible.length,
          })}
        </div>
      )}
      {adding && (
        <ManagementDialog
          title="Add reader"
          busy={busy}
          onClose={() => {
            close();
            setError("");
          }}
        >
          <form onSubmit={change}>
            <label>
              {t("Project")}
              <select name="project">
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.environment && " · " + p.environment}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("Username")}
              <input
                required
                autoComplete="off"
                name="username"
                pattern="[a-z0-9][a-z0-9_.\-]{2,39}"
              />
              <small>
                {t(
                  "Use 3–40 lowercase letters, digits, dots, underscores or hyphens.",
                )}
              </small>
            </label>
            <label>
              {t("Password")}
              <NewPasswordInput name="password" />
            </label>
            {error && <div role="alert">{t(error)}</div>}
            <button disabled={busy} className="primary">
              <Plus size={16} />
              {t("Add reader")}
            </button>
          </form>
        </ManagementDialog>
      )}
    </section>
  );
}
function NewPasswordInput({ name }: { name: "password" | "new" }) {
  const { t } = useI18n();
  const hint = t("Use at least 8 characters and no more than 72 bytes.");
  return (
    <>
      <input
        name={name}
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        maxLength={72}
        onInput={({ currentTarget: input }) => {
          const value = input.value;
          input.setCustomValidity(
            [...value].length < 8 || new TextEncoder().encode(value).length > 72
              ? hint
              : "",
          );
        }}
      />
      <small>{hint}</small>
    </>
  );
}

export function Password({
  close,
  changed,
}: {
  close: () => void;
  changed: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const { t } = useI18n();
  async function submit(e: FormEvent<HTMLFormElement>) {
    setBusy(true);
    try {
      await request("/admin/auth/password", "PUT", formValues(e));
      changed();
    } catch {
      setError(true);
      setBusy(false);
    }
  }
  return (
    <ManagementDialog title="Change password" busy={busy} onClose={close}>
      <form onSubmit={submit}>
        <label>
          {t("Current password")}
          <input
            type="password"
            name="old"
            required
            autoComplete="current-password"
          />
        </label>
        <label>
          {t("New password")}
          <NewPasswordInput name="new" />
        </label>
        <small>{t("Changing your password signs out all sessions.")}</small>
        {error && (
          <div role="alert">
            {t("Username or password does not meet requirements.")}
          </div>
        )}
        <button disabled={busy} className="primary">
          {t("Save")}
        </button>
      </form>
    </ManagementDialog>
  );
}
