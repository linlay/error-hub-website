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
    | "eventId"
    | "days"
    | "from"
    | "to"
    | "deviceRef",
    string
  >
>;

export type DeviceFilterState = {
  projectId?: string;
  scopeAll?: boolean;
  prefix?: string;
  version?: string;
  desktopVersion?: string;
  os?: string;
  osVersion?: string;
  arch?: string;
  deploymentMode?: string;
  channel?: string;
  days?: string;
  departmentId?: string;
  includeSubtree?: boolean;
  userQuery?: string;
  binding?: string;
};

export type HeatmapJump = {
  projectId?: string;
  scopeAll?: boolean;
  departmentId?: string;
  includeSubtree?: boolean;
  userId?: string;
  userName?: string;
  feature?: string;
  os?: string;
  osVersion?: string;
  desktopVersion?: string;
  arch?: string;
};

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
  deviceRef?: string;
  osVersion?: string;
  hardware?: Record<string, string | number>;

  breadcrumbs: string[];
  frames: {
    file: string;
    line: number;
    column: number;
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
