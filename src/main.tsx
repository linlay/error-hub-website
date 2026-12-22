import { useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  Activity,
  ChartNoAxesCombined,
  Code2,
  Eye,
  EyeOff,
  FolderKanban,
  Layers3,
  LogIn,
  Menu,
  Plus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { api, request, APIError } from "./api";
import { Language, useI18n } from "./i18n";
import { QueryFeedback } from "./components";
import { canAssociate, type User, type Project } from "./types";
import {
  CreateProject,
  Connect,
  Projects,
  Members,
  Password,
} from "./Settings";
import { DesktopErrors } from "./DesktopErrors";
import { Daily } from "./Daily";
import { Preferences, AppearanceProvider } from "./Preferences";
import "./theme.css";
import "./style.css";
import "./DesktopErrors.css";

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
function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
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
          <BrandMark />
          <Preferences toggle={toggle} />
        </div>
        <h1>Error Hub</h1>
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
    name: "Issues",
    group: "Workspace",
    description: "Last 30 days · up to 50,000 events",
    icon: Activity,
  },
  {
    name: "Daily trend",
    group: "Workspace",
    description: "Daily totals · 180 days · UTC",
    icon: ChartNoAxesCombined,
  },
  {
    name: "Projects",
    group: "Administration",
    description: "Projects and environments are isolated.",
    icon: FolderKanban,
  },
  {
    name: "Members",
    group: "Administration",
    description: "Readers can only view the assigned project.",
    icon: Users,
  },
];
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
  const [tab, setTab] = useState(0);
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
    setTab(0);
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
        <div className="brand">
          <BrandMark />
          <strong>Error Hub</strong>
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
          {["Workspace", "Administration"].map((group) =>
            group === "Workspace" || admin ? (
              <section key={group} aria-label={t(group)}>
                <h4>{t(group)}</h4>
                {pages.map(
                  ({ name, icon: Icon, group: pageGroup }, i) =>
                    pageGroup === group && (
                      <button
                        key={name}
                        aria-current={tab === i ? "page" : undefined}
                        onClick={() => {
                          setTab(i);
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
          <h1>{t(pages[tab].name)}</h1>
          {project && tab < 2 && (
            <div className="switcher">
              <select
                aria-label={t("Selected project")}
                title={[project.brand, project.name, project.environment].filter(Boolean).join(" · ")}
                value={project.id}
                onChange={(e) => select(e.target.value)}
              >
                {data.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.brand && p.brand + " · "}{p.name} · {p.environment}
                  </option>
                ))}
              </select>
              {!project.enabled && <span className="pill">{t("Paused")}</span>}
            </div>
          )}
          {project && <small>{t(pages[tab].description)}</small>}
          {admin && project && tab === 0 && (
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
          {admin && project && tab === 2 && (
            <button className="primary" onClick={() => setCreate(true)}>
              <Plus size={16} />
              {t("New project")}
            </button>
          )}
          {admin && project && tab === 3 && (
            <button className="primary" onClick={() => setAdding(true)}>
              <UserPlus size={16} />
              {t("Add reader")}
            </button>
          )}
        </header>
        <div className="workspace" key={tab}>
          {error && <div role="alert">{t(error)}</div>}
          <QueryFeedback query={projects} />
          {!projects.error && projects.data && !project && (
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
              {tab === 0 && (
                <DesktopErrors
                  key={project.id}
                  project={project}
                  readOnly={!admin}
                />
              )}
              {tab === 1 && (
                <Daily
                  key={project.id}
                  id={project.id}
                  showAccounts={canAssociate(project)}
                />
              )}
              {admin && tab === 2 && (
                <Projects
                  projects={data}
                  refresh={() => projects.refetch()}
                  connect={setConnection}
                  open={open}
                />
              )}
              {admin && tab === 3 && (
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
