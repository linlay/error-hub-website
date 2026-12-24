import { useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  Activity,
  Building2,
  LayoutDashboard,
  ChartColumn,
  ToggleRight,
  MessagesSquare,
  MonitorCog,
  Laptop,
  ScrollText,
  ChartNoAxesCombined,
  Code2,
  Eye,
  EyeOff,
  FolderKanban,
  Gauge,
  Layers3,
  LogIn,
  Menu,
  Plus,
  Upload,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { api, request, APIError } from "./api";
import { Language, useI18n } from "./i18n";
import { QueryFeedback } from "./components";
import type {
  User,
  Project,
  DesktopErrorFilters,
  DeviceFilterState,
  HeatmapJump,
} from "./types";
import {
  CreateProject,
  Connect,
  Projects,
  Members,
  Password,
} from "./Settings";
import { DesktopErrors } from "./DesktopErrors";
import { Devices } from "./Devices";
import { VersionQuality } from "./VersionQuality";
import { Organization } from "./Organization";
import { Rollout } from "./Rollout";
import { Usage } from "./Usage";
import { Daily } from "./Daily";
import { Preferences, AppearanceProvider } from "./Preferences";
import { Overview, Environments, Feedback, Audit } from "./Telemetry";
import "./theme.css";
import "./style.css";
import "./DesktopErrors.css";
import "./Telemetry.css";

// Keep each scroll area's idle timer independent, including nested dialog content.
const scrollbarTimers = new WeakMap<Element, number>();
document.addEventListener(
  "scroll",
  (event) => {
    const area =
      event.target === document ? document.scrollingElement : event.target;
    if (!(area instanceof Element)) return;
    window.clearTimeout(scrollbarTimers.get(area));
    area.setAttribute("data-scroll-active", "");
    scrollbarTimers.set(
      area,
      window.setTimeout(() => {
        area.removeAttribute("data-scroll-active");
        scrollbarTimers.delete(area);
      }, 3000),
    );
  },
  true,
);

const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, gcTime: 0 },
    mutations: { retry: false },
  },
});
function AppMark() {
  return (
    <span className="app-mark" aria-hidden="true">
      <Activity strokeWidth={2.4} />
    </span>
  );
}
function Login({
  login,
  toggle,
}: {
  login: (u: User) => void;
  toggle: () => void;
}) {
  const { t } = useI18n();
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    try {
      login(await request<User>("/admin/auth/login", "POST", values));
    } catch (e) {
      setError(
        e instanceof APIError && e.status === 429
          ? "Too many attempts. Try again in one minute."
          : e instanceof APIError && e.status === 401
            ? "Invalid username or password"
            : "Request failed",
      );
      setBusy(false);
    }
  }
  return (
    <main className="login-screen">
      <form className="login-panel" onSubmit={submit}>
        <div className="login-heading">
          <AppMark />
          <Preferences toggle={toggle} />
        </div>
        <h1>Telemetry</h1>
        <p>{t("Sign in")}</p>
        <label>
          {t("Username")}
          <input name="username" autoComplete="username" required autoFocus />
        </label>
        <label>
          {t("Password")}
          <span className="password-box">
            <input
              name="password"
              type={show ? "text" : "password"}
              required
              autoComplete="current-password"
            />
            <button
              type="button"
              className="icon-button"
              aria-label={t(show ? "Hide password" : "Show password")}
              onClick={() => setShow(!show)}
            >
              {show ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </span>
        </label>
        {error && <div role="alert">{t(error)}</div>}
        <button className="primary" disabled={busy}>
          <LogIn size={16} />
          {t(busy ? "Loading…" : "Sign in")}
        </button>
      </form>
    </main>
  );
}
const pages = [
  {
    name: "Overview",
    group: "Monitoring",
    description: "Last 7 days",
    icon: LayoutDashboard,
    admin: false,
  },
  {
    name: "Issues",
    group: "Quality & feedback",
    description: "Last 30 days · up to 50,000 events",
    icon: Activity,
    admin: false,
  },
  {
    name: "Version quality",
    group: "Quality & feedback",
    description: "Active installations, errors & startup rate",
    icon: Gauge,
    admin: false,
  },
  {
    name: "Daily trend",
    group: "Quality & feedback",
    description: "Daily totals · 180 days · UTC",
    icon: ChartNoAxesCombined,
    admin: false,
  },
  {
    name: "Feedback",
    group: "Quality & feedback",
    description: "User submissions · 180 days",
    icon: MessagesSquare,
    admin: true,
  },
  {
    name: "Devices",
    group: "Insights",
    description: "Reported installations · retained profiles",
    icon: Laptop,
    admin: false,
  },
  {
    name: "Environments",
    group: "Insights",
    description: "Versions, systems and toolchains",
    icon: MonitorCog,
    admin: false,
  },
  {
    name: "Usage insights",
    group: "Insights",
    description: "Completed UTC days only",
    icon: ChartColumn,
    admin: false,
  },
  {
    name: "Gradual rollout",
    group: "Insights",
    icon: ToggleRight,
    description: "Signed feature flags and release channels",
    admin: true,
  },
  {
    name: "Organization",
    group: "Administration",
    description: "Departments, roster import & bindings",
    icon: Building2,
    admin: true,
  },
  {
    name: "Projects",
    group: "Administration",
    description: "Projects and environments are isolated.",
    icon: FolderKanban,
    admin: true,
  },
  {
    name: "Members",
    group: "Administration",
    description: "Readers can only view the assigned project.",
    icon: Users,
    admin: true,
  },
  {
    name: "Audit log",
    group: "Administration",
    description: "Last 180 days · up to 50,000 changes",
    icon: ScrollText,
    admin: true,
  },
] as const;
type Tab = (typeof pages)[number]["name"];
function Console({
  user,
  exit,
  toggle,
}: {
  user: User;
  exit: () => void;
  toggle: () => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("Issues");
  const [eventId, setEventId] = useState("");
  const [issueFilters, setIssueFilters] = useState<DesktopErrorFilters>();
  const [deviceFilter, setDeviceFilter] = useState<DeviceFilterState>();
  const [orgFilter, setOrgFilter] = useState<DeviceFilterState>();
  const [orgUserId, setOrgUserId] = useState("");
  const [qualityVersion, setQualityVersion] = useState("");
  const [heatmapJump, setHeatmapJump] = useState<HeatmapJump>();
  const [importingOrg, setImportingOrg] = useState(false);
  const [jumpSeq, setJumpSeq] = useState(0);
  const current = pages.find((page) => page.name === tab)!;
  const navigate = (to: Tab, event = "") => {
    setEventId(event);
    setIssueFilters(undefined);
    setDeviceFilter(undefined);
    setOrgFilter(undefined);
    setOrgUserId("");
    setQualityVersion("");
    setHeatmapJump(undefined);
    setTab(to);
  };
  const openDevices = (filter: DeviceFilterState) => {
    if (filter.projectId) select(filter.projectId);
    setDeviceFilter(filter);
    setJumpSeq((s) => s + 1);
    setTab("Devices");
  };
  const openOrgDirectory = (filter?: DeviceFilterState, userId = "") => {
    setOrgFilter(filter);
    setOrgUserId(userId);
    setJumpSeq((s) => s + 1);
    setTab("Organization");
  };
  const openHeatmap = (jump: HeatmapJump) => {
    if (jump.projectId) select(jump.projectId);
    setHeatmapJump(jump);
    setJumpSeq((s) => s + 1);
    setTab("Usage insights");
  };
  const openVersionQuality = (version = "") => {
    setQualityVersion(version);
    setJumpSeq((s) => s + 1);
    setTab("Version quality");
  };
  const openIssuesWith = (filters: DesktopErrorFilters) => {
    setEventId("");
    setIssueFilters(filters);
    setJumpSeq((s) => s + 1);
    setTab("Issues");
  };
  const [selection, select] = useState("");
  const [navigation, setNavigation] = useState(false);
  const menuToggle = useRef<HTMLButtonElement>(null);
  const [adding, setAdding] = useState(false);
  const [create, setCreate] = useState(false);
  const [password, setPassword] = useState(false);
  const [connection, setConnection] = useState<{
    project: Project;
    token: string;
  }>();
  const [error, setError] = useState("");
  const admin = !user.project;
  const projects = useQuery({
    queryKey: ["projects", user.username, user.project],
    queryFn: api.projects,
  });
  const data = projects.data ?? [];
  const project = data.find((p) => p.id === selection) ?? data[0];
  const open = (id: string) => {
    select(id);
    navigate("Issues");
    void client.invalidateQueries({ queryKey: ["issues", id] });
  };
  async function logout() {
    try {
      await request("/admin/auth/logout", "POST", {});
      exit();
    } catch {
      setError("Request failed");
    }
  }
  return (
    <div className="shell">
      <aside
        className={"sidebar" + (navigation ? " expanded" : "")}
        onKeyDown={(e) => {
          if (navigation && e.key === "Escape") {
            setNavigation(false);
            menuToggle.current?.focus();
          }
        }}
      >
        <div className="app-title">
          <AppMark />
          <strong>Telemetry</strong>
        </div>
        <button
          ref={menuToggle}
          className="mobile-toggle icon-button"
          aria-label={t(navigation ? "Close navigation" : "Open navigation")}
          aria-expanded={navigation}
          aria-controls="main-navigation"
          onClick={() => setNavigation(!navigation)}
        >
          {navigation ? <X size={21} /> : <Menu size={21} />}
        </button>
        <nav id="main-navigation" aria-label={t("Main navigation")}>
          {[...new Set(pages.map((page) => page.group))].map((group) =>
            group !== "Administration" || admin ? (
              <section key={group} aria-label={t(group)}>
                <h4>{t(group)}</h4>
                {pages.map(
                  ({ name, icon: Icon, group: pageGroup, admin: restricted }) =>
                    pageGroup === group &&
                    (!restricted || admin) && (
                      <button
                        key={name}
                        aria-current={tab === name ? "page" : undefined}
                        onClick={() => {
                          navigate(name);
                          setNavigation(false);
                          if (navigation) menuToggle.current?.focus();
                        }}
                      >
                        <Icon size={18} />
                        {t(name)}
                      </button>
                    ),
                )}
              </section>
            ) : null,
          )}
        </nav>
        <div className="sidebar-footer">
          <Preferences
            toggle={toggle}
            account={{ user, password: () => setPassword(true), logout }}
          />
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <h1>{t(current.name)}</h1>
          {project &&
            current.group !== "Administration" &&
            tab !== "Devices" && (
              <div className="switcher">
                <select
                  aria-label={t("Selected project")}
                  title={[project.name, project.environment]
                    .filter(Boolean)
                    .join(" · ")}
                  value={project.id}
                  onChange={(e) => {
                    setEventId("");
                    setIssueFilters(undefined);
                    select(e.target.value);
                  }}
                >
                  {data.map((p) => (
                    <option value={p.id} key={p.id}>
                      {p.name}
                      {p.environment && " · " + p.environment}
                    </option>
                  ))}
                </select>
                {!project.enabled && (
                  <span className="pill">{t("Paused")}</span>
                )}
              </div>
            )}
          {project && <small>{t(current.description)}</small>}
          {admin && project && tab === "Issues" && (
            <button
              className="primary connect"
              aria-label={t("Connect")}
              title={t("Connect")}
              onClick={() => setConnection({ project, token: "" })}
            >
              <Code2 size={16} />
              <span>{t("Connect")}</span>
            </button>
          )}
          {admin && tab === "Organization" && (
            <button className="primary" onClick={() => setImportingOrg(true)}>
              <Upload size={16} />
              {t("Import CSV")}
            </button>
          )}
          {admin && project && tab === "Projects" && (
            <button className="primary" onClick={() => setCreate(true)}>
              <Plus size={16} />
              {t("New project")}
            </button>
          )}
          {admin && project && tab === "Members" && (
            <button className="primary" onClick={() => setAdding(true)}>
              <UserPlus size={16} />
              {t("Add reader")}
            </button>
          )}
        </header>
        <div className="workspace" key={tab}>
          {error && <div role="alert">{t(error)}</div>}
          <QueryFeedback query={projects} />
          {admin && tab === "Audit log" && <Audit />}
          {admin && tab === "Organization" && (
            <Organization
              key={jumpSeq}
              projects={data}
              initialFilter={orgFilter}
              initialUserId={orgUserId}
              importing={importingOrg}
              closeImport={() => setImportingOrg(false)}
              onOpenDevices={openDevices}
              onOpenHeatmap={openHeatmap}
            />
          )}
          {!projects.error &&
            projects.data &&
            !project &&
            tab !== "Audit log" &&
            tab !== "Organization" && (
              <section className="panel setup">
                <div className="burst">
                  <Layers3 size={32} />
                </div>
                <h2>{t(admin ? "No projects yet" : "No project selected")}</h2>
                {admin && (
                  <>
                    <p>
                      {t(
                        "Start collecting errors from a client app or a backend service.",
                      )}
                    </p>
                    <button className="primary" onClick={() => setCreate(true)}>
                      <Plus size={17} />
                      {t("New project")}
                    </button>
                  </>
                )}
              </section>
            )}
          {!projects.error && project && (
            <>
              {tab === "Overview" && (
                <Overview
                  key={project.id}
                  id={project.id}
                  admin={admin}
                  navigate={navigate}
                  openDevices={openDevices}
                />
              )}
              {tab === "Devices" && (
                <Devices
                  key={jumpSeq + ":" + (admin ? "admin" : project.id)}
                  projects={data}
                  activeProjectId={project.id}
                  admin={admin}
                  initialFilter={deviceFilter}
                  onSwitchToOrg={admin ? (f) => openOrgDirectory(f) : undefined}
                  onOpenUser={admin ? (uid) => openOrgDirectory(undefined, uid) : undefined}
                  onOpenHeatmap={admin ? openHeatmap : undefined}
                />
              )}
              {tab === "Environments" && (
                <Environments
                  key={project.id}
                  id={project.id}
                  openDevices={openDevices}
                />
              )}
              {tab === "Version quality" && (
                <VersionQuality
                  key={project.id + ":" + jumpSeq}
                  project={project}
                  initialVersion={qualityVersion}
                  onOpenIssues={({ version, fromMs, toMs }) =>
                    openIssuesWith({
                      version,
                      from: String(fromMs),
                      to: String(toMs),
                    })
                  }
                  onOpenLatestDevices={({ projectId, version }) =>
                    openDevices({ projectId, version })
                  }
                />
              )}
              {tab === "Gradual rollout" && admin && (
                <Rollout
                  key={project.id}
                  project={project}
                  onOpenVersionQuality={openVersionQuality}
                />
              )}
              {tab === "Usage insights" && (
                <Usage
                  key={project.id + ":" + jumpSeq}
                  id={project.id}
                  admin={admin}
                  projects={data}
                  initialOrgJump={heatmapJump}
                />
              )}
              {tab === "Feedback" && admin && (
                <Feedback
                  key={project.id}
                  id={project.id}
                  openEvent={(id) => navigate("Issues", id)}
                />
              )}
              {tab === "Issues" && (
                <DesktopErrors
                  initialEventId={eventId}
                  initialFilters={issueFilters}
                  key={project.id + ":" + jumpSeq}
                  project={project}
                  readOnly={!admin}
                />
              )}
              {tab === "Daily trend" && (
                <Daily
                  key={project.id}
                  id={project.id}
                  client={project.kind === "client"}
                />
              )}
              {admin && tab === "Projects" && (
                <Projects
                  projects={data}
                  refresh={() => projects.refetch()}
                  connect={setConnection}
                  open={open}
                />
              )}
              {admin && tab === "Members" && (
                <Members
                  projects={data}
                  adding={adding}
                  close={() => setAdding(false)}
                />
              )}
            </>
          )}
        </div>
      </main>
      {create && (
        <CreateProject
          close={() => setCreate(false)}
          created={(c) => {
            setCreate(false);
            select(c.project.id);
            setConnection(c);
            void projects.refetch();
          }}
        />
      )}
      {connection && (
        <Connect
          item={connection}
          close={() => setConnection(undefined)}
          open={open}
        />
      )}
      {password && <Password close={() => setPassword(false)} changed={exit} />}
    </div>
  );
}
function App() {
  const [locale, setLocale] = useState(
    localStorage.getItem("eh.language") === "en-US" ? "en-US" : "zh-CN",
  );
  const [user, setUser] = useState<User | null>();
  const [problem, setProblem] = useState(false);
  const toggle = () => setLocale(locale === "zh-CN" ? "en-US" : "zh-CN");
  function exit() {
    client.clear();
    setUser(null);
  }
  useEffect(() => {
    localStorage.setItem("eh.language", locale);
    document.documentElement.lang = locale;
  }, [locale]);
  useEffect(() => {
    const check = () =>
      api
        .me()
        .then((u) =>
          setUser((prev) => {
            if (
              prev &&
              (prev.username !== u.username || prev.project !== u.project)
            )
              client.clear();
            return u;
          }),
        )
        .catch((e) => {
          if (e instanceof APIError && e.status === 401) exit();
          else setProblem(true);
        });
    window.addEventListener("session-expired", exit);
    window.addEventListener("focus", check);
    void check();
    return () => {
      window.removeEventListener("session-expired", exit);
      window.removeEventListener("focus", check);
    };
  }, []);
  return (
    <Language.Provider value={locale}>
      {problem ? (
        <div className="empty">
          <button onClick={() => location.reload()}>
            {locale === "zh-CN" ? "连接失败，重试" : "Retry connection"}
          </button>
        </div>
      ) : user === undefined ? (
        <div className="empty">
          <Activity />
        </div>
      ) : user ? (
        <Console
          key={user.username + ":" + user.project}
          user={user}
          exit={exit}
          toggle={toggle}
        />
      ) : (
        <Login login={setUser} toggle={toggle} />
      )}
    </Language.Provider>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <AppearanceProvider>
      <App />
    </AppearanceProvider>
  </QueryClientProvider>,
);
