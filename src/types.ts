export type DesktopErrorStatus =
  "open" | "investigating" | "resolved" | "regressed";
export type DesktopErrorFilters = Partial<
  Record<
    | "brand"
    | "module"
    | "version"
    | "os"
    | "host"
    | "accountRef"
    | "attribution"
    | "severity"
    | "status"
    | "eventId",
    string
  >
>;

type DesktopFailure = {
  brand: string;
  module: string;
  action: string;
  code: string;
  errorType: string;
  severity: "warning" | "error" | "fatal";
  version: string;
  os: string;
  host: string;
};

export type DesktopIssue = DesktopFailure & {
  id: string;
  status: DesktopErrorStatus;
  firstSeen: number;
  lastSeen: number;
  events: number;
  devices: number;
  accounts: number;
  associated: number;
};

export type DesktopErrorPage = {
  items: DesktopIssue[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    events: number;
    devices: number;
    accounts: number;
    associated: number;
    issues: number;
    fatal: number;
  };
  trend: { day: string; events: number }[];
};

export type DesktopErrorEvent = DesktopFailure & {
  attribution: "anonymous" | "associated" | "service";
  account?: ReportAccount;
  hostVersion?: string;
  eventId: string;
  occurredAt: number;
  process: string;
  message?: string;
  arch: string;
  buildId: string;

  breadcrumbs: string[];
  frames: {
    file: string;
    line: number;
    column: number;
    sourceFile?: string;
    sourceLine?: number;
    sourceColumn?: number;
  }[];
};
export type Project = {
  id: string;
  name: string;
  brand: string;
  environment: string;
  kind: "client" | "service";
  enabled: boolean;
};
export type User = { username: string; project: string };
export type Change = {
  actor: string;
  at: number;
  previous: DesktopErrorStatus;
  status: DesktopErrorStatus;
};
export type Day = {
  day: string;
  total: number;
  fatal: number;
  associated: number;
  associatedFatal: number;
};

export type ReportAccount = { ref: string; subject: string };

export function canAssociate(p: Project) {
  return p.kind === "client" && p.brand === "zenmind" &&
    ["zenmind-desktop", "agent-webclient", "agent-platform"].includes(p.name);
}
