export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function onLoginPage(): boolean {
  return window.location.pathname.replace(/\/+$/, "") === "/login";
}

let redirectingToLogin = false;

/** Opens the login screen; after logging in, the user comes back to this page (see app/login). */
function redirectToLogin(): void {
  if (redirectingToLogin) return;
  redirectingToLogin = true;
  const next = window.location.pathname + window.location.search;
  window.location.replace(`/login?next=${encodeURIComponent(next)}`);
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    ...options,
    credentials: "include",
    headers: {
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(options.headers ?? {}),
    },
  });

  // 401 means there is no valid session (it expired, or the user logged out in another tab), so
  // show the login screen rather than an empty page or a bare 「ログインが必要です」. Not for the
  // login form itself, where 401 means a wrong ID or password.
  if (res.status === 401 && typeof window !== "undefined" && !path.startsWith("/auth/login") && !onLoginPage()) {
    redirectToLogin();
    // Never settles, so the page keeps showing its loading state until the login screen opens.
    return new Promise<T>(() => {});
  }

  if (!res.ok) {
    let message = "エラーが発生しました。もう一度お試しください。";
    try {
      const data = await res.json();
      if (typeof data?.detail === "string") {
        message = data.detail;
      }
    } catch {
    }
    throw new ApiError(message, res.status);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return res.json() as Promise<T>;
}

export function apiJson<T>(path: string, method: string, body?: unknown): Promise<T> {
  return apiFetch<T>(path, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
