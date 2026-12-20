import {
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { Search, Copy, X, Check, SearchX } from "lucide-react";
import { useI18n } from "./i18n";
export function useDebouncedValue<T>(value: T) {
  const [v, set] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => set(value), 220);
    return () => clearTimeout(id);
  }, [value]);
  return v;
}
export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export const integer = (n: number) => n.toLocaleString();
export function ManagementDialog({
  title,
  busy,
  onClose,
  children,
}: {
  title: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useI18n();
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className="dialog"
      ref={ref}
      aria-label={t(title)}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header>
        <h2>{t(title)}</h2>
        <button
          type="button"
          className="icon-button"
          disabled={busy}
          aria-label={t("Close")}
          onClick={onClose}
        >
          <X size={17} />
        </button>
      </header>
      <div className="dialog-content">{children}</div>
    </dialog>
  );
}
export function CopyValueButton({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  const [done, set] = useState("");
  const { t } = useI18n();
  return (
    <button
      className="copy"
      type="button"
      aria-label={label}
      title={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set("Copied");
        } catch {
          set("Copy failed");
        }
        setTimeout(() => set(""), 2000);
      }}
    >
      {done === "Copied" ? <Check size={14} /> : <Copy size={14} />}
      {t(done)}
    </button>
  );
}
export function QueryFeedback({
  query,
}: {
  query: {
    isFetching: boolean;
    error: unknown;
    data: unknown;
    refetch: () => unknown;
  };
}) {
  const { t } = useI18n();
  if (query.error)
    return (
      <div role="alert">
        {t("Failed to load data")}{" "}
        <button onClick={() => query.refetch()}>{t("Retry")}</button>
      </div>
    );
  return !query.data && query.isFetching ? (
    <p role="status">{t("Loading…")}</p>
  ) : null;
}
export function StatusPill({ label }: { label: string }) {
  const { t } = useI18n();
  return <span className={"pill " + label.split(" ")[0]}>{t(label)}</span>;
}
export function EmptyState({ title }: { title: string }) {
  const { t } = useI18n();
  return (
    <div className="empty">
      <SearchX size={28} />
      {t(title)}
    </div>
  );
}
export function IconButton({
  label,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={"icon-button " + className}
      {...props}
    />
  );
}

export function SearchField({
  label,
  value,
  onChange,
  placeholder,
  invalid,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  invalid?: boolean;
}) {
  return (
    <label className="search">
      <Search size={16} />
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder ?? label}
        value={value}
        aria-invalid={invalid}
        title={value || label}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
