import { useState, type FormEvent } from "react";
import {
  Plus,
  PauseCircle,
  PlayCircle,
  Activity,
  RefreshCw,
  UserMinus,
  ChevronRight,
  Code2,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { request } from "./api";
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
import { canAssociate, type Project, type User } from "./types";

const formValues = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >;
};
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
  item: Project;
  close: () => void;
  open: (id: string) => void;
}) {
  const p = item;
  const { t } = useI18n();
  const url = location.origin + "/api/v1/events";
  const web = p.id === "webclient";
  const mobile = p.id === "mobile";
  const platform = p.id === "platform";
  const payload = {
    ...(canAssociate(p) ? { userId: "example-6", username: "Example" } : {}),
    eventId: "00000000000000000000000000000001",
    occurredAt: Date.now(),
    app: {
      version: "1.0.0",
      buildId:
        web || platform || mobile ? "11111111-2222-4333-8444-555555555555" : "unknown",
    },
    runtime: mobile
      ? { host: "mobile", os: "ios", arch: "unknown", process: "react-native" }
      : platform
        ? { host: "desktop", os: "darwin", arch: "arm64", process: "service" }
        : { host: "desktop", os: "darwin", arch: "arm64", process: web ? "webclient" : "main" },
    error: {
      severity: mobile ? "fatal" : "error",
      type: platform ? "GoError" : "Error",
      frames: [],
      ...(platform
        ? {
            module: "agent-platform",
            action: "persist-run",
            code: "RUN_PERSIST_FAILED",
          }
        : mobile
          ? { module: "shell", action: "render", code: "RENDER_FAILED" }
          : {
              module: web ? "agent-webclient" : "updates",
              action: web ? "render" : "verify-package",
              code: web ? "RENDER_FAILED" : "UPDATE_CHECKSUM_MISMATCH",
            }),
    },
    breadcrumbs: [],
  };
  const projectHeaders = "-H 'X-Project-ID: " + p.id + "'";
  const example =
    `curl -i -X POST '${url}' -H 'Content-Type: application/json' ${projectHeaders} -H 'X-Device-ID: 00000000000000000000000000000002' ` +
    "--data-binary '" +
    JSON.stringify(payload) +
    "'";
  return (
    <ManagementDialog title="Connect" onClose={close}>
      <h3>{p.name}</h3>
      <CodeLine label={t("Collector URL")} value={url} />
      <CodeLine label="X-Project-ID" value={p.id} />
      <p>
        {t(
          canAssociate(p)
            ? "Optional userId and username are supplied by the client for diagnostics only. They do not authenticate the user. Send no cookies or credentials."
            : "Send anonymous events without cookies or credentials.",
        )}
      </p>
      <CodeLine label={t("Connection example")} value={example} />
      <small>
        {t(
          "Replace the sample IDs and timestamp before sending. Retries reuse the same event ID.",
        )}
      </small>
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
  connect: (p: Project) => void;
  open: (id: string) => void;
}) {
  const { t } = useI18n();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function update(
    p: Project,
    changes: { enabled: boolean },
  ) {
    if (
      changes.enabled === false &&
      !confirm(t("Pause collection for this project?"))
    )
      return;
    setBusy(true);
    setError("");
    try {
      await request(
        "/admin/projects/" + p.id,
        "PUT",
        changes,
      );
      refresh();
    } catch (e) {
      setError("Request failed");
    } finally {
      setBusy(false);
    }
  }
  const [query, setQuery] = useState("");
  const visible = projects.filter((p) => matches(query, p.name));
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
                  <td className="center">
                    <StatusPill label={p.enabled ? "Enabled" : "Paused"} />
                  </td>
                  <td className="center">
                    <span className="muted-cell">{t(canAssociate(p) ? "Anonymous / associated" : "Anonymous")}</span>
                  </td>
                  <td>
                    <div className="actions">
                      <IconButton
                        label={t("Connect")}
                        onClick={() => connect(p)}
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
