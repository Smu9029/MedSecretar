export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
export async function api<T = any>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const headers: Record<string, string> = { "X-Requested-With": "priem" };
  if (body !== undefined && !(body instanceof FormData))
    headers["Content-Type"] = "application/json";
  let r: Response;
  try {
    r = await fetch("/api" + path, {
      method,
      headers,
      body:
        body instanceof FormData
          ? body
          : body === undefined
            ? undefined
            : JSON.stringify(body),
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError(
      0,
      "Сервер недоступен. Проверьте, что приложение запущено.",
    );
  }
  if (!r.ok) {
    let msg = "Не удалось выполнить действие";
    try {
      const data = await r.json();
      msg =
        typeof data.detail === "string"
          ? data.detail
          : "Проверьте заполненные поля";
    } catch {}
    if (r.status === 401 && path != "/auth/login" && path != "/auth/me")
      window.dispatchEvent(new Event("session-expired"));
    throw new ApiError(r.status, msg);
  }
  // DELETE and update endpoints may succeed without a JSON response body.
  if (r.status === 204) return undefined as T;
  return r.json();
}
export async function download(path: string, name: string) {
  const r = await fetch("/api" + path, { credentials: "same-origin" });
  if (!r.ok) {
    let data;
    try {
      data = await r.json();
    } catch {}
    throw new Error(data?.detail || "Не удалось скачать файл");
  }
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
