import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Plus,
  RefreshCw,
  FlaskConical,
  Undo2,
  Send,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { request, APIError } from "./api";
import { useI18n } from "./i18n";
import {
  QueryFeedback,
  ManagementDialog,
  CopyValueButton,
  IconButton,
  EmptyState,
  integer,
  useDebouncedValue,
} from "./components";
import { modesText, systems } from "./Telemetry";
import type { Project } from "./types";

type Rule = {
  percent: number;
  deploymentMode?: string;
  channel?: string;
  os?: string;
  minVersion?: string;
  maxVersion?: string;
  subjects?: string[];
};
type Artifact = { os: string; arch: string; url: string; sha256: string };
type Flag = {
  key: string;
  description: string;
  enabled: boolean;
  rules: Rule[];
};
type Channel = {
  channel: string;
  version: string;
  releaseNotes: string;
  rules: Rule[];
  artifacts: Artifact[];
};
type Entry = {
  version: number;
  at: number;
  actor: string;
  restoredFrom: number;
};
type Draft = { flags: Flag[]; channels: Channel[] };
type Status = Draft & {
  revision: string;
  publicKey: string | null;
  history: Entry[];
  current: (Entry & Draft) | null;
};
type Result = {
  flags: Record<string, boolean>;
  release?: Artifact & Pick<Channel, "channel" | "version" | "releaseNotes">;
};
type Operation =
  | "flags"
  | "channels"
  | "publish"
  | "rollback"
  | "simulate"
  | "delete";
type Modal = { op: Operation; item?: Flag | Channel; status: Status };
const channels = ["stable", "beta", "canary", "internal"];
const arches = ["arm64", "x64", "amd64"];
const versionPattern = String.raw`[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}(-(alpha|beta|rc|canary|internal)\.[0-9]{1,6})?`;
const validVersion = new RegExp("^" + versionPattern + "$");
const choices = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, k]));
const base = "/admin/rollout/";

function Quality({
  id,
  version,
  onOpenVersionQuality,
}: {
  id: string;
  version: string;
  onOpenVersionQuality?: (version: string) => void;
}) {
  const { t } = useI18n();
  const v = useDebouncedValue(version);
  const q = useQuery({
    queryKey: ["release-quality", id, v],
    enabled: validVersion.test(v),
    queryFn: ({ signal }) =>
      request<{ events: number; fatal: number; feedback: number }>(
        base + "quality?version=" + encodeURIComponent(v),
        "GET",
        undefined,
        id,
        signal,
      ),
  });
  if (!validVersion.test(version) || version !== v) return null;
  return (
    <>
      <QueryFeedback query={q} />
      {q.data && (
        <div className="quality">
          <small>
            {version} · {t("Last 30 days")}
          </small>
          <span>
            {t("Error events")} <b>{integer(q.data.events)}</b>
          </span>
          <span>
            {t("Fatal rate")}{" "}
            <b>
              {q.data.events
                ? ((q.data.fatal * 100) / q.data.events).toFixed(1) + "%"
                : "—"}
            </b>
          </span>
          <span>
            {t("Feedback")} <b>{integer(q.data.feedback)}</b>
          </span>
          {onOpenVersionQuality && (
            <button
              type="button"
              className="link-button"
              onClick={() => onOpenVersionQuality(version)}
            >
              {t("Open version quality")} →
            </button>
          )}
        </div>
      )}
    </>
  );
}

function Select({
  label,
  name,
  values,
  value,
  all = false,
  locked = false,
}: {
  label: string;
  name: string;
  values: Record<string, string>;
  value?: string;
  all?: boolean;
  locked?: boolean;
}) {
  const { t } = useI18n();
  return (
    <label>
      {t(label)}
      <select name={name} defaultValue={value} disabled={locked}>
        {all && <option value="">{t("Any")}</option>}
        {Object.entries(values).map(([k, v]) => (
          <option value={k} key={k}>
            {t(v)}
          </option>
        ))}
      </select>
    </label>
  );
}

function RolloutDialog({
  modal,
  project,
  close,
  refresh,
  onOpenVersionQuality,
}: {
  modal: Modal;
  project: Project;
  close: () => void;
  refresh: () => Promise<unknown>;
  onOpenVersionQuality?: (version: string) => void;
}) {
  const { op, item, status } = modal;
  const { t } = useI18n();
  const service = project.kind === "service";
  const flag = item && "key" in item ? item : undefined;
  const ch = item && "channel" in item ? item : undefined;
  const key = flag?.key ?? ch?.channel;
  const titles = {
    flags: flag ? "Edit flag" : "New flag",
    channels: ch ? "Edit channel" : "New channel",
    simulate: "Simulate draft",
    publish: "Publish draft",
    rollback: "Roll back",
    delete: "Delete draft item",
  };
  const [rules, setRules] = useState(() =>
    (item?.rules ?? [{ percent: 0 }]).map((v, i) => ({ v, i })),
  );
  const [files, setFiles] = useState(() =>
    (
      ch?.artifacts ?? [
        {
          os: service ? "linux" : "darwin",
          arch: service ? "amd64" : "arm64",
          url: "",
          sha256: "",
        },
      ]
    ).map((v, i) => ({ v, i })),
  );
  const [testId] = useState(() =>
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) =>
      v.toString(16).padStart(2, "0"),
    ).join(""),
  );
  const [version, setVersion] = useState(
    ch?.version ??
      (op === "simulate" ? "0.6.0" : (flag?.rules[0]?.minVersion ?? "")),
  );
  const [result, setResult] = useState<Result>();
  const submit = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const view = op === "delete" ? (flag ? "flags" : "channels") : op;
      const method =
        op === "delete"
          ? "DELETE"
          : op === "flags" || op === "channels"
            ? "PUT"
            : "POST";
      return request<Result>(
        base + view,
        method,
        { revision: status.revision, ...payload },
        project.id,
      );
    },
    onSuccess: async (data) => {
      if (op === "simulate") {
        setResult(data);
        return;
      }
      await refresh();
      close();
    },
  });
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const get = (k: string) => String(form.get(k) ?? "").trim();
    if (op === "simulate") {
      submit.mutate(Object.fromEntries(form.entries()));
      return;
    }
    if (op === "delete") {
      submit.mutate({ key });
      return;
    }
    if (op === "publish" || op === "rollback") {
      submit.mutate({});
      return;
    }
    const matches = rules.map(({ i }) => {
      const field = (k: string) => get(k + i);
      return {
        percent: Number(field("percent")),
        channel: field("targetChannel"),
        deploymentMode: field("mode"),
        os: field("os"),
        minVersion: field("min"),
        maxVersion: field("max"),
        subjects: field("subjects")
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
      };
    });
    const name = key ?? get("name");
    const value =
      op === "flags"
        ? {
            key: name,
            enabled: form.has("enabled"),
            description: get("description"),
            rules: matches,
          }
        : {
            channel: name,
            version: get("version"),
            releaseNotes: get("notes"),
            rules: matches,
            artifacts: files.map(({ i }) => ({
              os: get("system" + i),
              arch: get("arch" + i),
              url: get("url" + i),
              sha256: get("sha" + i).toLowerCase(),
            })),
          };
    submit.mutate({ key: name, value });
  }
  const versionInput = (
    <label>
      {t("Version")}
      <input
        name="version"
        required
        pattern={versionPattern}
        placeholder="0.6.1-beta.1"
        value={version}
        onChange={(e) => setVersion(e.target.value)}
      />
    </label>
  );
  const error = submit.error instanceof APIError ? submit.error.status : 0;
  const editing = op === "flags" || op === "channels";
  const previous = status.history[1];
  return (
    <ManagementDialog
      title={titles[op]}
      busy={submit.isPending}
      onClose={close}
    >
      <form
        onSubmit={save}
        onChange={() => setResult(undefined)}
        className="rollout-form"
      >
        <fieldset disabled={submit.isPending}>
          {op === "flags" && (
            <>
              <div className="rollout-fields">
                <label>
                  {t("Flag key")}
                  <input
                    name="name"
                    onChange={(e) =>
                      e.target.setCustomValidity(
                        !flag &&
                          status.flags.some((f) => f.key === e.target.value)
                          ? t("This flag already exists")
                          : "",
                      )
                    }
                    required
                    pattern="[a-z][a-z0-9_\-]{0,63}"
                    readOnly={!!flag}
                    defaultValue={flag?.key}
                    placeholder="new-work-panel"
                  />
                </label>
                <label className="check">
                  <input
                    name="enabled"
                    type="checkbox"
                    defaultChecked={flag?.enabled ?? true}
                  />
                  {t("Flag enabled")}
                </label>
              </div>
              <label>
                {t("Description")}
                <input
                  name="description"
                  maxLength={100}
                  defaultValue={flag?.description}
                />
              </label>
            </>
          )}
          {op === "channels" && (
            <>
              <div className="rollout-fields">
                <Select
                  label="Channel"
                  name="name"
                  locked={!!ch}
                  values={choices(
                    ch
                      ? [ch.channel]
                      : channels.filter(
                          (v) => !status.channels.some((c) => c.channel === v),
                        ),
                  )}
                />
                {versionInput}
              </div>
              <label>
                {t("Release notes")}
                <textarea
                  name="notes"
                  rows={2}
                  maxLength={1024}
                  defaultValue={ch?.releaseNotes}
                />
              </label>
              {files.map(({ v, i }, index) => (
                <div className="release-block" key={i}>
                  <div className="release-line">
                    <b>
                      {t("Package")} {index + 1}
                    </b>
                    {files.length > 1 && (
                      <IconButton
                        label={t("Remove package")}
                        onClick={() => setFiles(files.filter((f) => f.i !== i))}
                      >
                        <Trash2 size={15} />
                      </IconButton>
                    )}
                  </div>
                  <div className="rollout-fields">
                    <Select
                      label="Operating system"
                      name={"system" + i}
                      values={systems}
                      value={v.os}
                    />
                    <Select
                      label="Architecture"
                      name={"arch" + i}
                      values={choices(arches)}
                      value={v.arch}
                    />
                  </div>
                  <label>
                    {t("Download URL")}
                    <input
                      type="url"
                      name={"url" + i}
                      required
                      maxLength={1024}
                      pattern="https://.+"
                      placeholder="https://downloads.example.test/app.dmg"
                      defaultValue={v.url}
                    />
                  </label>
                  <label>
                    SHA-256
                    <input
                      name={"sha" + i}
                      required
                      pattern="[a-fA-F0-9]{64}"
                      defaultValue={v.sha256}
                      placeholder={t("64 hexadecimal characters")}
                    />
                  </label>
                </div>
              ))}
              {files.length < 15 && (
                <button
                  type="button"
                  onClick={() =>
                    setFiles([
                      ...files,
                      {
                        i: files[files.length - 1].i + 1,
                        v: { ...files[0].v, url: "", sha256: "" },
                      },
                    ])
                  }
                >
                  <Plus size={15} />
                  {t("Add package")}
                </button>
              )}
            </>
          )}
          {editing && (
            <>
              <small>
                {t(
                  "Any matching rule qualifies. All conditions in a rule must match. 0% reaches nobody.",
                )}
              </small>
              {rules.map(({ v, i }, index) => (
                <div className="release-block" key={i}>
                  <div className="release-line">
                    <b>
                      {t("Rule")} {index + 1}
                    </b>
                    {rules.length > 1 && (
                      <IconButton
                        label={t("Remove rule")}
                        onClick={() => setRules(rules.filter((r) => r.i !== i))}
                      >
                        <Trash2 size={15} />
                      </IconButton>
                    )}
                  </div>
                  <div className="rollout-fields">
                    <label>
                      {t("Percentage")}
                      <input
                        name={"percent" + i}
                        type="number"
                        min={0}
                        max={100}
                        required
                        defaultValue={v.percent}
                      />
                    </label>
                    {op === "flags" && (
                      <Select
                        label="Channel"
                        name={"targetChannel" + i}
                        values={choices(channels)}
                        all
                        value={v.channel}
                      />
                    )}
                    <Select
                      label="Deployment"
                      name={"mode" + i}
                      values={modesText}
                      all
                      value={v.deploymentMode}
                    />
                    <Select
                      label="Operating system"
                      name={"os" + i}
                      values={systems}
                      all
                      value={v.os}
                    />
                    <label>
                      {t("From version")}
                      <input
                        name={"min" + i}
                        pattern={versionPattern}
                        defaultValue={v.minVersion}
                        placeholder="0.6.0"
                      />
                    </label>
                    <label>
                      {t("Through version")}
                      <input
                        name={"max" + i}
                        pattern={versionPattern}
                        defaultValue={v.maxVersion}
                        placeholder="0.6.9"
                      />
                    </label>
                  </div>
                  {!service && (
                    <label>
                      {t("SSO subjects · one per line, optional")}
                      <textarea
                        rows={2}
                        name={"subjects" + i}
                        defaultValue={v.subjects?.join("\n")}
                      />
                    </label>
                  )}
                </div>
              ))}
              {rules.length < 10 && (
                <button
                  type="button"
                  onClick={() =>
                    setRules([
                      ...rules,
                      { v: { percent: 0 }, i: rules[rules.length - 1].i + 1 },
                    ])
                  }
                >
                  <Plus size={15} />
                  {t("Add rule")}
                </button>
              )}
              {op === "flags" && (
                <label>
                  {t("Check version quality")}
                  <input
                    placeholder="0.6.0"
                    value={version}
                    onChange={(e) => setVersion(e.target.value)}
                  />
                </label>
              )}
            </>
          )}
          {op === "simulate" && (
            <>
              <small>
                {t("Uses saved drafts only. Test inputs are discarded.")}
              </small>
              <div className="rollout-fields">
                <Select
                  label="Channel"
                  name="channel"
                  values={choices(channels)}
                  value={status.channels[0]?.channel}
                />
                {versionInput}
                <Select
                  label="Deployment"
                  name="deploymentMode"
                  values={
                    service
                      ? { standalone_linux: modesText.standalone_linux }
                      : modesText
                  }
                />
                <Select
                  label="Operating system"
                  name="os"
                  values={service ? { linux: "Linux" } : systems}
                />
                <Select
                  label="Architecture"
                  name="arch"
                  values={choices(arches)}
                  value={service ? "amd64" : "arm64"}
                />
                {!service && (
                  <label>
                    {t("Test SSO subject")}
                    <input name="subject" />
                  </label>
                )}
              </div>
              <label>
                {t("Test installation ID")}
                <input
                  name="deviceId"
                  required
                  pattern="[a-f0-9]{32}"
                  defaultValue={testId}
                />
              </label>
              {result && (
                <div className="release-block" role="status">
                  {Object.entries(result.flags).map(([k, v]) => (
                    <div key={k} className="release-line">
                      <code>{k}</code>
                      <b>{t(v ? "Matched" : "Not matched")}</b>
                    </div>
                  ))}
                  <div>
                    {result.release
                      ? t("Recommended version") +
                        " · " +
                        result.release.version
                      : t("No update offered")}
                  </div>
                  {result.release && (
                    <small>
                      {result.release.url} · {result.release.sha256}
                    </small>
                  )}
                </div>
              )}
            </>
          )}
          {(editing || op === "simulate") && (
            <Quality
              id={project.id}
              version={version}
              onOpenVersionQuality={
                onOpenVersionQuality
                  ? (v) => {
                      close();
                      onOpenVersionQuality(v);
                    }
                  : undefined
              }
            />
          )}
          {op === "delete" && (
            <p>
              {key} · {t("Removal takes effect after publication.")}
            </p>
          )}
          {op === "publish" && (
            <>
              <p>
                {t("Replace the live configuration with all saved drafts?")}
              </p>
              <p>
                {t("Feature flags")} × {status.flags.length} ·{" "}
                {t("Release channels")} × {status.channels.length}
              </p>
            </>
          )}
          {op === "rollback" && (
            <p>
              {t(
                "Restore the previous configuration as a new signed snapshot? Drafts stay unchanged.",
              )}{" "}
              · v{previous?.version}
            </p>
          )}
        </fieldset>
        {submit.error && (
          <div role="alert">
            {t(
              error === 409
                ? "Draft changed. Close and refresh before trying again."
                : error === 400
                  ? "Check the rules, version range, package URL and field sizes."
                  : error === 503
                    ? "Signing or storage unavailable"
                    : "Request failed",
            )}
          </div>
        )}
        <button className="primary" disabled={submit.isPending}>
          {t(
            editing
              ? "Save draft"
              : op === "simulate"
                ? "Run simulation"
                : op === "delete"
                  ? "Delete"
                  : op === "publish"
                    ? "Confirm publication"
                    : "Confirm rollback",
          )}
        </button>
      </form>
    </ManagementDialog>
  );
}

export function Rollout({
  project,
  onOpenVersionQuality,
}: {
  project: Project;
  onOpenVersionQuality?: (version: string) => void;
}) {
  const { t, locale } = useI18n();
  const [modal, setModal] = useState<Modal>();
  const [live, setLive] = useState(false);
  const [tab, setTab] = useState("Feature flags");
  const [version, setVersion] = useState("");
  const q = useQuery({
    queryKey: ["rollout", project.id],
    queryFn: ({ signal }) =>
      request<Status>(base + "status", "GET", undefined, project.id, signal),
  });
  const status = q.data;
  if (!status) return <QueryFeedback query={q} />;
  const source = live && status.current ? status.current : status;
  const changed =
    !status.current ||
    JSON.stringify(sourceDraft(status)) !==
      JSON.stringify(sourceDraft(status.current));
  const open = (op: Operation, item?: Flag | Channel) =>
    setModal({ op, item, status });
  const flagView = tab === "Feature flags";
  const history = tab === "Snapshot history";
  const list = flagView ? source.flags : source.channels;
  return (
    <>
      <QueryFeedback query={q} />
      <section className="panel release-intro">
        <header className="telemetry-controls">
          <div>
            <h2>
              {status.current
                ? t("Live snapshot") + " v" + status.current.version
                : t("No live snapshot")}
            </h2>
            <small>
              {t(
                !status.publicKey
                  ? "Set TELEMETRY_SIGNING_KEY to enable publication and client access."
                  : changed
                    ? "Drafts have not been published"
                    : "Drafts match the live snapshot",
              )}
            </small>
          </div>
          <div className="actions">
            <IconButton
              label={t("Refresh")}
              onClick={() => void q.refetch()}
              disabled={q.isFetching}
            >
              <RefreshCw size={16} />
            </IconButton>
            <button onClick={() => open("simulate")}>
              <FlaskConical size={15} />
              {t("Simulate draft")}
            </button>
            <button
              disabled={!status.publicKey || status.history.length < 2}
              onClick={() => open("rollback")}
            >
              <Undo2 size={15} />
              {t("Roll back")}
            </button>
            <button
              className="primary"
              disabled={!status.publicKey || !changed}
              onClick={() => open("publish")}
            >
              <Send size={15} />
              {t("Publish draft")}
            </button>
          </div>
        </header>
        {status.publicKey && (
          <div className="release-key">
            <ShieldCheck size={15} />
            <small>{t("Verification key")}</small>
            <code>{status.publicKey}</code>
            <CopyValueButton
              value={status.publicKey}
              label={t("Copy public key")}
            />
          </div>
        )}
      </section>
      <section className="panel release-list">
        <header className="telemetry-controls">
          <div className="actions">
            {["Feature flags", "Release channels", "Snapshot history"].map(
              (k) => (
                <button
                  key={k}
                  aria-pressed={tab === k}
                  onClick={() => setTab(k)}
                >
                  {t(k)}
                </button>
              ),
            )}
          </div>
          {!history && (
            <div className="actions">
              <select
                value={live ? "live" : "draft"}
                aria-label={t("Configuration")}
                onChange={(e) => setLive(e.target.value === "live")}
              >
                <option value="draft">{t("Drafts")}</option>
                <option value="live" disabled={!status.current}>
                  {t("Live")}
                </option>
              </select>
              {!live && (
                <button
                  className="primary"
                  disabled={list.length >= (flagView ? 100 : 4)}
                  onClick={() => open(flagView ? "flags" : "channels")}
                >
                  <Plus size={15} />
                  {t(flagView ? "New flag" : "New channel")}
                </button>
              )}
            </div>
          )}
        </header>
        {history ? (
          status.history.length === 0 ? (
            <EmptyState title="No live snapshot" />
          ) : (
            status.history.map((v) => (
              <div className="release-row" key={v.version}>
                <b>
                  v{v.version} ·{" "}
                  {t(
                    v.restoredFrom ? "Snapshot restored" : "Snapshot published",
                  )}
                  {v.restoredFrom ? " v" + v.restoredFrom : ""}
                </b>
                <small>
                  {v.actor} · {new Date(v.at).toLocaleString(locale)}
                </small>
              </div>
            ))
          )
        ) : !list.length ? (
          <EmptyState
            title={flagView ? "No feature flags" : "No release channels"}
          />
        ) : (
          list.map((item) => {
            const flag = "key" in item;
            const k = flag ? item.key : item.channel;
            return (
              <article className="release-row" key={k}>
                <div className="release-info">
                  <div className="release-line">
                    <h3>{k}</h3>
                    <span className="pill">
                      {flag
                        ? t(item.enabled ? "Flag enabled" : "Flag disabled")
                        : item.version}
                    </span>
                  </div>
                  {(flag ? item.description : item.releaseNotes) && (
                    <p>{flag ? item.description : item.releaseNotes}</p>
                  )}
                  {item.rules.map((r, i) => (
                    <small key={i}>
                      {[
                        r.percent + "%",
                        r.channel,
                        r.deploymentMode && t(modesText[r.deploymentMode]),
                        r.os && systems[r.os],
                        r.minVersion && "≥ " + r.minVersion,
                        r.maxVersion && "≤ " + r.maxVersion,
                        r.subjects?.length && "SSO × " + r.subjects.length,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  ))}
                  {!flag && (
                    <>
                      {item.artifacts.map((a) => (
                        <details key={a.os + a.arch}>
                          <summary>
                            {systems[a.os]} · {a.arch}
                          </summary>
                          <small>
                            {a.url}
                            <br />
                            SHA-256 · {a.sha256}
                          </small>
                        </details>
                      ))}
                      <Quality
                        id={project.id}
                        version={item.version}
                        onOpenVersionQuality={onOpenVersionQuality}
                      />
                    </>
                  )}
                </div>
                {!live && (
                  <div className="actions">
                    <button
                      onClick={() => open(flag ? "flags" : "channels", item)}
                    >
                      {t("Edit")}
                    </button>
                    <IconButton
                      label={t("Delete") + " " + k}
                      onClick={() => open("delete", item)}
                    >
                      <Trash2 size={15} />
                    </IconButton>
                  </div>
                )}
              </article>
            );
          })
        )}
      </section>
      {!history && flagView && (
        <section className="panel release-quality">
          <label>
            {t("Check version quality")}
            <input
              value={version}
              placeholder="0.6.0"
              onChange={(e) => setVersion(e.target.value)}
            />
          </label>
          <Quality
            id={project.id}
            version={version}
            onOpenVersionQuality={onOpenVersionQuality}
          />
        </section>
      )}
      {modal && (
        <RolloutDialog
          modal={modal}
          project={project}
          close={() => setModal(undefined)}
          refresh={q.refetch}
          onOpenVersionQuality={onOpenVersionQuality}
        />
      )}
    </>
  );
}
function sourceDraft({ flags, channels }: Draft) {
  return { flags, channels };
}
