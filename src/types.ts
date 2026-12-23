export type DesktopErrorStatus =
  "open" | "investigating" | "resolved" | "regressed";
export type DesktopErrorFilters = Partial<
  Record<
    | "module"
    | "version"
    | "os"
    | "host"
    | "deploymentMode"
    | "accountRef"
    | "authMode"
    | "severity"
    | "status"
    | "eventId",
    string
  >
>;

type DesktopFailure = {
  module: string;
  action: string;
  code: string;
  errorType: string;
  severity: "warning" | "error" | "fatal";
  version: string;
  os: string;
  host?: string;
};

export type DesktopIssue = DesktopFailure & {
  id: string;
  status: DesktopErrorStatus;
  firstSeen: number;
  lastSeen: number;
  events: number;
  devices: number;
  accounts: number;
  authenticated: number;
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
    authenticated: number;
    issues: number;
    fatal: number;
  };
  trend: { day: string; events: number }[];
};

export type DesktopErrorEvent = DesktopFailure & {
  authMode: "anonymous" | "authenticated" | "service";
  account?: ReportAccount;
  hostVersion?: string;
  deploymentMode?: string;
  eventId: string;
  occurredAt: number;
  process?: string;
  message?: string;
  arch: string;
  buildId?: string;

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
  environment: string;
  kind: "client" | "service";
  enabled: boolean;
  tokenPending?: boolean;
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
  authenticated: number;
  authenticatedFatal: number;
};

export type ReportAccount = { ref: string; subject: string; name?: string };
