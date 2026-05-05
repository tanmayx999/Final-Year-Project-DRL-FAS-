const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";
const REGISTER_API_BASE =
  import.meta.env.VITE_REGISTER_API_BASE_URL ?? "http://localhost:8000";
const VERIFY_API_BASE =
  import.meta.env.VITE_VERIFY_API_BASE_URL ?? "http://localhost:5001";

export const API_ENDPOINTS = {
  register: `${REGISTER_API_BASE}/api/register`,
  verify: `${VERIFY_API_BASE}/api/verify`,
  registerChallenges: `${REGISTER_API_BASE}/api/challenges`,
  verifyChallenges: `${VERIFY_API_BASE}/api/challenges`,
  adminUsers: `${REGISTER_API_BASE}/admin/users`,
  adminLogin: `${REGISTER_API_BASE}/admin/auth/login`,
  registerHealth: `${REGISTER_API_BASE}/health`,
  verifyHealth: `${VERIFY_API_BASE}/health`,
  auditLog: `${REGISTER_API_BASE}/api/audit-log`,
  auditLogList: `${REGISTER_API_BASE}/api/audit-logs`,
  aiAssistant: `${REGISTER_API_BASE}/api/ai-assistant`,
};

interface ApiErrorShape {
  detail?: string;
  message?: string;
}

export async function getApiErrorMessage(
  response: Response,
  fallback: string
): Promise<string> {
  try {
    const body = (await response.json()) as ApiErrorShape;
    return body.detail || body.message || fallback;
  } catch {
    try {
      const text = await response.text();
      return text || fallback;
    } catch {
      return fallback;
    }
  }
}

function buildLoopbackFallbackUrl(url: string): string | null {
  if (url.includes("localhost")) {
    return url.replace("localhost", "127.0.0.1");
  }
  if (url.includes("127.0.0.1")) {
    return url.replace("127.0.0.1", "localhost");
  }
  return null;
}

export function getCandidateUrls(url: string): string[] {
  const fallback = buildLoopbackFallbackUrl(url);
  return fallback ? [url, fallback] : [url];
}

export async function postJsonWithFallback<T>(
  url: string,
  body: unknown
): Promise<{ response: Response; resolvedUrl: string }> {
  const candidates = getCandidateUrls(url);
  let lastNetworkError: unknown = null;

  for (const candidate of candidates) {
    try {
      const response = await fetch(candidate, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      return { response, resolvedUrl: candidate };
    } catch (error) {
      lastNetworkError = error;
    }
  }

  throw lastNetworkError ?? new Error("Network request failed");
}

export async function checkHealthWithFallback(url: string): Promise<boolean> {
  const candidates = getCandidateUrls(url);
  for (const candidate of candidates) {
    try {
      const response = await fetch(candidate, { method: "GET" });
      if (response.ok) return true;
    } catch {
      // try next candidate
    }
  }
  return false;
}
