import {
  createContext,
  useContext,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  ChevronDown,
  KeyRound,
  Languages,
  LogOut,
  Monitor,
  Moon,
  Palette,
  Sun,
  UserRound,
} from "lucide-react";
import { useI18n } from "./i18n";
import type { User } from "./types";

const backgrounds = {
  glass: "Frosted glass",
  neutral: "Neutral flat",
  paper: "Warm paper",
  blueprint: "Blueprint",
};
const modes = [
  ["system", "System", Monitor],
  ["light", "Light", Sun],
  ["dark", "Dark", Moon],
] as const;
const dark = window.matchMedia("(prefers-color-scheme: dark)");

function useAppearance() {
  const [background, setBackground] = useState(() => {
    const saved = localStorage.getItem("eh.background");
    return saved && Object.keys(backgrounds).includes(saved) ? saved : "glass";
  });
  const [mode, setMode] = useState(() => {
    const saved = localStorage.getItem("eh.theme");
    return modes.find(([value]) => value === saved)?.[0] ?? "system";
  });

  useLayoutEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      root.dataset.theme =
        mode === "system" ? (dark.matches ? "dark" : "light") : mode;
    };
    root.dataset.background = background;
    apply();
    localStorage.setItem("eh.background", background);
    localStorage.setItem("eh.theme", mode);
    dark.addEventListener("change", apply);
    return () => dark.removeEventListener("change", apply);
  }, [background, mode]);
  return { background, setBackground, mode, setMode };
}

const Appearance = createContext<ReturnType<typeof useAppearance> | null>(null);

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const preferences = useAppearance();
  return (
    <Appearance.Provider value={preferences}>{children}</Appearance.Provider>
  );
}

type Account = { user: User; password: () => void; logout: () => void };

export function Preferences({
  toggle,
  account,
}: {
  toggle: () => void;
  account?: Account;
}) {
  const { t, locale } = useI18n();
  const { background, setBackground, mode, setMode } = useContext(Appearance)!;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const closeOutside = (e: Event) => {
      if (!menu.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [open]);

  const label = t(account ? "Account settings" : "Preferences");
  return (
    <div
      className="preferences"
      ref={menu}
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        ref={trigger}
        className={account ? "user-trigger" : "icon-button"}
        type="button"
        aria-label={label}
        title={account ? account.user.username : label}
        aria-expanded={open}
        aria-controls={open ? "preferences" : undefined}
        onClick={() => setOpen(!open)}
      >
        {account ? (
          <>
            <UserRound size={16} />
            <span>{account.user.username}</span>
            <ChevronDown size={14} />
          </>
        ) : (
          <Palette size={17} />
        )}
      </button>
      {open && (
        <div className="preferences-menu" id="preferences">
          {account && (
            <strong>
              {account.user.username} ·{" "}
              {t(account.user.project ? "Read only" : "Administrator")}
            </strong>
          )}
          <button type="button" aria-label={t("Language")} onClick={toggle}>
            <Languages size={16} />
            {t("Language")}
            <span>{locale === "zh-CN" ? "English" : "中文"}</span>
          </button>
          <label>
            <span>
              <Palette size={16} />
              {t("Background theme")}
            </span>
            <select
              value={background}
              onChange={(e) => setBackground(e.target.value)}
            >
              {Object.entries(backgrounds).map(([value, name]) => (
                <option value={value} key={value}>
                  {t(name)}
                </option>
              ))}
            </select>
          </label>
          <div className="mode" role="group" aria-label={t("Appearance")}>
            {modes.map(([value, name, Icon]) => (
              <button
                key={value}
                className="icon-button"
                type="button"
                aria-label={t(name)}
                title={t(name)}
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
              >
                <Icon size={16} />
              </button>
            ))}
          </div>
          {account && (
            <>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  trigger.current?.focus();
                  account.password();
                }}
              >
                <KeyRound size={16} />
                {t("Change password")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  account.logout();
                }}
              >
                <LogOut size={16} />
                {t("Sign out")}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
