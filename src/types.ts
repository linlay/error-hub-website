export type DesktopErrorStatus =
  | "open"
  | "investigating"
  | "resolved"
  | "regressed";
export type DesktopErrorFilters = Partial<
  Record<
    | "brand"
    | "module"
    | "version"
    | "platform"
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
  platform: string;
};

export type DesktopIssue = DesktopFailure & {
  id: string;
  status: DesktopErrorStatus;
  firstSeen: number;
  lastSeen: number;
  events: number;
  devices: number;
};

export type DesktopErrorPage = {
  items: DesktopIssue[];
  total: number;
  page: number;
  pageSize: number;
  summary: { events: number; devices: number; issues: number; fatal: number };
  trend: { day: string; events: number }[];
};

export type DesktopErrorEvent = DesktopFailure & {
  schemaVersion: 1;
  eventId: string;
  occurredAt: number;
  process: string;
  message?: string;
  arch: string;
  buildId: string;
  webclientBuildId?: string;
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
  kind: "desktop" | "service";
  enabled: boolean;
  legacy: boolean;
};
export type User = { username: string; project: string };
export type Change = {
  actor: string;
  at: number;
  previous: DesktopErrorStatus;
  status: DesktopErrorStatus;
};
export type Day = { day: string; total: number; fatal: number };
