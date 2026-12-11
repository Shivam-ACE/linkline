import { API_BASE_URL, SHORT_LINK_BASE_URL } from "../config.js";

const apiBase = API_BASE_URL.replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(status, detail, retryAfter) {
    super(detail);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export async function request(path, { method = "GET", token, body, signal } = {}) {
  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers["Content-Type"] = "application/json";

  let response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      method, headers, signal, body: body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(0, "Couldn’t reach the server. Check your connection and try again.");
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = typeof payload?.detail === "string"
      ? payload.detail
      : "Something went wrong. Please try again.";
    throw new ApiError(response.status, detail, response.headers.get("Retry-After"));
  }
  if (payload === null) throw new ApiError(0, "The server returned an unexpected response. Please try again.");
  return payload;
}

export function shortUrl(code) {
  return `${SHORT_LINK_BASE_URL.replace(/\/+$/, "")}/${encodeURIComponent(code)}`;
}

// The short link without its scheme, for display: "lnk.example/abc".
export function displayShortUrl(code) {
  const url = new URL(shortUrl(code));
  return url.host + url.pathname;
}
