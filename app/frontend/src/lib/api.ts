import type {
  AnalysisResult,
  HealthResponse,
  JobRequest,
  JobStatus,
} from "@/types/analysis";

const API_BASE = String(import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

export class ApiError extends Error {
  status: number;
  code: string;
  hint?: string;

  constructor(message: string, status: number, code = "HTTP_ERROR", hint?: string | null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.hint = hint || undefined;
  }
}

async function parseResponse<T>(res: Response): Promise<T> {
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    if (!res.ok) {
      throw new ApiError(
        `Server returned ${res.status} (non-JSON response). Is the FastAPI backend running?`,
        res.status
      );
    }
  }

  if (!res.ok) {
    const obj = (data ?? {}) as Record<string, unknown>;
    const detail = obj.detail;
    const message =
      typeof detail === "string"
        ? detail
        : typeof obj.message === "string"
          ? obj.message
          : detail && typeof detail === "object" && typeof (detail as Record<string, unknown>).message === "string"
            ? String((detail as Record<string, unknown>).message)
            : `Request failed with status ${res.status}.`;
    const code = typeof obj.code === "string" ? obj.code : "HTTP_ERROR";
    const hint = typeof obj.hint === "string" ? obj.hint : null;
    throw new ApiError(message, res.status, code, hint);
  }

  return data as T;
}

export async function getHealth(): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE}/api/health`, { cache: "no-store" });
  return parseResponse<HealthResponse>(res);
}

export async function createJob(payload: JobRequest): Promise<string> {
  const res = await fetch(`${API_BASE}/api/jobs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await parseResponse<{ jobId: string }>(res);
  return data.jobId;
}

export async function getJob(jobId: string): Promise<JobStatus> {
  const res = await fetch(`${API_BASE}/api/jobs/${encodeURIComponent(jobId)}`, {
    cache: "no-store",
  });
  return parseResponse<JobStatus>(res);
}

export async function cancelJob(jobId: string): Promise<void> {
  try {
    await fetch(`${API_BASE}/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: "POST",
    });
  } catch {
    // Best-effort cancellation; caller stops local polling regardless.
  }
}

// Synchronous spec endpoints are also exposed for integrations/tests.
export async function analyzeUrlSync(
  url: string,
  opts?: { username?: string; year?: number; month?: number; depth?: number }
): Promise<AnalysisResult> {
  const res = await fetch(`${API_BASE}/api/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, ...opts }),
  });
  return parseResponse<AnalysisResult>(res);
}

export async function analyzePgnSync(pgn: string, depth?: number): Promise<AnalysisResult> {
  const res = await fetch(`${API_BASE}/api/analyze-pgn`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pgn, ...(depth !== undefined ? { depth } : {}) }),
  });
  return parseResponse<AnalysisResult>(res);
}
