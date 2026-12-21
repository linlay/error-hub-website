import type {
  User,
  Project,
  DesktopErrorPage,
  ReportAccount,
  DesktopIssue,
  DesktopErrorEvent,
  DesktopErrorFilters,
  DesktopErrorStatus,
} from "./types";
export class APIError extends Error {
  constructor(
    readonly status: number,
    text: string,
  ) {
    super(text);
  }
}
export async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
  project?: string,
  signal?: AbortSignal,
): Promise<T> {
  const deadline = AbortSignal.timeout(15000);
  const response = await fetch(path, {
    method,
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    credentials: "same-origin",
    mode: "same-origin",
    redirect: "error",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(project ? { "X-Project-ID": project } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    if (response.status === 401 && path !== "/admin/auth/login")
      window.dispatchEvent(new Event("session-expired"));
    throw new APIError(
      response.status,
      (await response.json().catch(() => null))?.error || "Request failed",
    );
  }
  return response.status === 204 ? (undefined as T) : response.json();
}
export const api = {
  me: () => request<User>("/admin/auth/me"),
  projects: () => request<Project[]>("/admin/projects"),
  issueAPI(project: string) {
    const base = "/admin/issues";
    const query = (obj: DesktopErrorFilters) =>
      new URLSearchParams(Object.entries(obj).filter(([, v]) => v)).toString();
    const path = (id: string) => {
      if (!/^[0-9a-f]{32}$/.test(id)) throw Error("Invalid issue ID");
      return base + "/" + id;
    };
    return {
      accounts: (
        id: string,
        filters: DesktopErrorFilters,
        page: number,
        signal: AbortSignal,
      ) =>
        request<{
          total: number;
          items: (ReportAccount & { events: number; lastSeen: number })[];
          pageSize: number;
        }>(
          path(id) +
            "/accounts?page=" +
            page +
            "&pageSize=10&" +
            query(filters),
          "GET",
          undefined,
          project,
          signal,
        ),
      desktopErrors: (
        filters: DesktopErrorFilters,
        page: number,
        signal: AbortSignal,
      ) =>
        request<DesktopErrorPage>(
          base + "?page=" + page + "&pageSize=20&" + query(filters),
          "GET",
          undefined,
          project,
          signal,
        ),
      desktopError: (
        id: string,
        filters: DesktopErrorFilters,
        signal: AbortSignal,
      ) =>
        request<{ issue: DesktopIssue; events: DesktopErrorEvent[] }>(
          path(id) + "?" + query(filters),
          "GET",
          undefined,
          project,
          signal,
        ),
      updateDesktopError: (
        id: string,
        status: Exclude<DesktopErrorStatus, "regressed">,
      ) =>
        request<{ status: DesktopErrorStatus }>(
          path(id),
          "PUT",
          { status },
          project,
        ),
    };
  },
};
