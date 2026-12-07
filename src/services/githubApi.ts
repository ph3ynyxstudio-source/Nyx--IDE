import { decodeUtf8Base64, encodeUtf8Base64 } from "./textEncoding";

const API_BASE = "https://api.github.com";
const REQUEST_TIMEOUT_MS = 15000;

export interface GithubUser {
  login: string;
  name: string | null;
}

export interface GithubRepo {
  id: number;
  name: string;
  fullName: string;
  defaultBranch: string;
  isPrivate: boolean;
}

export interface GithubFile {
  sha: string;
  content: string;
}

export interface GithubTreeResult {
  paths: string[];
  truncated: boolean;
}

export interface GithubPutResult {
  commitSha: string;
  fileSha: string;
}

export interface GithubWorkflowRun {
  id: number;
  status: string;
  conclusion: string | null;
  htmlUrl: string;
}

export interface GithubArtifact {
  id: number;
  name: string;
  sizeInBytes: number;
  expired: boolean;
  downloadUrl: string;
}

export type GithubErrorKind =
  | "invalid_token"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "validation"
  | "network"
  | "timeout"
  | "unknown";

export class GithubApiError extends Error {
  kind: GithubErrorKind;
  status?: number;
  details?: string;

  constructor(kind: GithubErrorKind, message: string, status?: number, details?: string) {
    super(message);
    this.name = "GithubApiError";
    this.kind = kind;
    this.status = status;
    this.details = details;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT";
  body?: unknown;
}

function failureFromStatus(status: number, details?: string): GithubApiError {
  switch (status) {
    case 401:
      return new GithubApiError("invalid_token", "Token invalide ou expiré (401).", status, details);
    case 403:
      return new GithubApiError(
        "forbidden",
        "Accès refusé (403) : permissions insuffisantes ou limite de requêtes atteinte.",
        status,
        details
      );
    case 404:
      return new GithubApiError("not_found", "Ressource introuvable sur GitHub (404).", status, details);
    case 409:
      return new GithubApiError(
        "conflict",
        "Conflit (409) : la ressource a changé sur GitHub. Faites un Pull puis réessayez.",
        status,
        details
      );
    case 422:
      return new GithubApiError("validation", "Requête refusée par GitHub (422).", status, details);
    default:
      return new GithubApiError("unknown", `Réponse inattendue de GitHub (${status}).`, status, details);
  }
}

async function githubRequest<T>(
  path: string,
  token: string,
  { method = "GET", body }: RequestOptions = {}
): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new GithubApiError("timeout", "GitHub ne répond pas (délai dépassé). Réessayez.");
    }
    throw new GithubApiError(
      "network",
      "Impossible de joindre GitHub. Vérifiez votre connexion internet."
    );
  } finally {
    window.clearTimeout(timer);
  }

  if (!response.ok) {
    let details: string | undefined;
    try {
      const payload = (await response.json()) as { message?: string };
      details = payload.message;
    } catch {
      // Corps d'erreur non JSON : on ignore
    }
    throw failureFromStatus(response.status, details);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

/** Valide le PAT via GET /user et retourne le profil associé. */
export async function validateToken(token: string): Promise<GithubUser> {
  const data = await githubRequest<{ login: string; name: string | null }>("/user", token);
  return { login: data.login, name: data.name ?? null };
}

/** Récupère les 30 dépôts les plus récemment mis à jour de l'utilisateur. */
export async function fetchUserRepos(token: string): Promise<GithubRepo[]> {
  const data = await githubRequest<
    Array<{ id: number; name: string; full_name: string; default_branch: string; private: boolean }>
  >("/user/repos?sort=updated&per_page=30", token);

  return data.map((repo) => ({
    id: repo.id,
    name: repo.name,
    fullName: repo.full_name,
    defaultBranch: repo.default_branch,
    isPrivate: repo.private,
  }));
}

/** GET /repos/{owner}/{repo}/git/trees/{branch}?recursive=1 : liste des fichiers (blob). */
export async function getRepoTree(
  token: string,
  fullName: string,
  branch: string
): Promise<GithubTreeResult> {
  const data = await githubRequest<{
    truncated?: boolean;
    tree: Array<{ path: string; type: string }>;
  }>(`/repos/${fullName}/git/trees/${encodeURIComponent(branch)}?recursive=1`, token);

  const paths = data.tree
    .filter((entry) => entry.type === "blob")
    .map((entry) => entry.path);

  return { paths, truncated: Boolean(data.truncated) };
}

/** GET /repos/{owner}/{repo}/contents/{path}?ref={branch} : sha + contenu décodé. */
export async function getFileContent(
  token: string,
  fullName: string,
  path: string,
  branch: string
): Promise<GithubFile> {
  const data = await githubRequest<{
    type?: string;
    sha: string;
    content?: string;
    encoding?: string;
  }>(`/repos/${fullName}/contents/${encodePath(path)}?ref=${encodeURIComponent(branch)}`, token);

  if (Array.isArray(data) || data.type !== "file") {
    throw new GithubApiError("unknown", `${path} n'est pas un fichier.`);
  }
  if (data.encoding !== "base64" || typeof data.content !== "string") {
    throw new GithubApiError("unknown", `${path} est trop volumineux pour l'API Contents (> 1 Mo).`);
  }
  return { sha: data.sha, content: decodeUtf8Base64(data.content) };
}

/** PUT /repos/{owner}/{repo}/contents/{path} : crée ou met à jour un fichier (1 commit). */
export async function putFileContent(
  token: string,
  fullName: string,
  path: string,
  params: { message: string; content: string; branch: string; sha?: string }
): Promise<GithubPutResult> {
  const data = await githubRequest<{ commit: { sha: string }; content: { sha: string } }>(
    `/repos/${fullName}/contents/${encodePath(path)}`,
    token,
    {
      method: "PUT",
      body: {
        message: params.message,
        content: encodeUtf8Base64(params.content),
        branch: params.branch,
        ...(params.sha ? { sha: params.sha } : {}),
      },
    }
  );
  return { commitSha: data.commit.sha, fileSha: data.content.sha };
}

/** POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches */
export async function dispatchWorkflow(
  token: string,
  fullName: string,
  workflowId: string,
  ref: string
): Promise<void> {
  await githubRequest<void>(
    `/repos/${fullName}/actions/workflows/${encodeURIComponent(workflowId)}/dispatches`,
    token,
    { method: "POST", body: { ref } }
  );
}

/** GET /repos/{owner}/{repo}/actions/runs?per_page=1 : dernière exécution déclenchée manuellement. */
export async function getLatestRun(
  token: string,
  fullName: string,
  branch: string
): Promise<GithubWorkflowRun | null> {
  const data = await githubRequest<{
    workflow_runs: Array<{ id: number; status: string; conclusion: string | null; html_url: string }>;
  }>(
    `/repos/${fullName}/actions/runs?per_page=1&event=workflow_dispatch&branch=${encodeURIComponent(branch)}`,
    token
  );
  const run = data.workflow_runs[0];
  return run
    ? { id: run.id, status: run.status, conclusion: run.conclusion, htmlUrl: run.html_url }
    : null;
}

/** GET /repos/{owner}/{repo}/actions/runs/{run_id}/artifacts */
export async function getRunArtifacts(
  token: string,
  fullName: string,
  runId: number
): Promise<GithubArtifact[]> {
  const data = await githubRequest<{
    artifacts: Array<{
      id: number;
      name: string;
      size_in_bytes: number;
      expired: boolean;
      archive_download_url: string;
    }>;
  }>(`/repos/${fullName}/actions/runs/${runId}/artifacts`, token);

  return data.artifacts.map((a) => ({
    id: a.id,
    name: a.name,
    sizeInBytes: a.size_in_bytes,
    expired: a.expired,
    downloadUrl: a.archive_download_url,
  }));
}
