import { useEffect, useState } from "react";
import {
  GithubApiError,
  GithubRepo,
  GithubUser,
  fetchUserRepos,
  validateToken,
} from "./githubApi";
import {
  clearGithubToken,
  loadGithubToken,
  loadSelectedRepo,
  saveGithubToken,
  saveSelectedRepo,
} from "./githubAuth";

type LogFn = (message: string) => void;

function toMessage(err: unknown): { message: string; invalidToken: boolean } {
  if (err instanceof GithubApiError) {
    return { message: err.message, invalidToken: err.kind === "invalid_token" };
  }
  return { message: "Erreur inattendue pendant la connexion à GitHub.", invalidToken: false };
}

/** Session GitHub : validation du PAT, dépôts, dépôt cible. Toute la logique réseau passe par githubApi. */
export function useGithubSession(log: LogFn) {
  const [token, setToken] = useState<string | null>(() => loadGithubToken());
  const [user, setUser] = useState<GithubUser | null>(null);
  const [repos, setRepos] = useState<GithubRepo[]>([]);
  const [selectedRepoName, setSelectedRepoName] = useState<string | null>(() => loadSelectedRepo());
  const [tokenInput, setTokenInput] = useState("");
  const [isConnecting, setIsConnecting] = useState(false);
  const [isLoadingRepos, setIsLoadingRepos] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [reposError, setReposError] = useState<string | null>(null);

  const disconnect = (reason?: string) => {
    clearGithubToken();
    setToken(null);
    setUser(null);
    setRepos([]);
    setSelectedRepoName(null);
    setReposError(null);
    log(reason ?? "GitHub account unlinked.");
  };

  const loadRepos = async (activeToken: string) => {
    setIsLoadingRepos(true);
    setReposError(null);
    try {
      const list = await fetchUserRepos(activeToken);
      setRepos(list);
      const remembered = loadSelectedRepo();
      const target = list.find((r) => r.fullName === remembered) ?? list[0] ?? null;
      setSelectedRepoName(target ? target.fullName : null);
      if (target) saveSelectedRepo(target.fullName);
      log(`GitHub: ${list.length} dépôt(s) récupéré(s).`);
    } catch (err) {
      const { message, invalidToken } = toMessage(err);
      log(`GitHub: échec de la récupération des dépôts — ${message}`);
      if (invalidToken) {
        disconnect("GitHub: session expirée, reconnexion requise.");
        setAuthError(message);
      } else {
        setReposError(message);
      }
    } finally {
      setIsLoadingRepos(false);
    }
  };

  // Restaure la session au démarrage : le token mémorisé est revalidé avant usage.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const profile = await validateToken(token);
        if (cancelled) return;
        setUser(profile);
        log(`GitHub: session restaurée (@${profile.login}).`);
        await loadRepos(token);
      } catch (err) {
        if (cancelled) return;
        const { message, invalidToken } = toMessage(err);
        log(`GitHub: validation du token impossible — ${message}`);
        if (invalidToken) {
          disconnect("GitHub: token mémorisé refusé, reconnexion requise.");
          setAuthError(message);
        } else {
          setReposError(message);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connect = async () => {
    const candidate = tokenInput.trim();
    if (!candidate) {
      setAuthError("Collez votre Personal Access Token.");
      return;
    }
    setIsConnecting(true);
    setAuthError(null);
    try {
      const profile = await validateToken(candidate);
      const saved = saveGithubToken(candidate);
      setToken(saved);
      setUser(profile);
      setTokenInput("");
      log(`GitHub: connecté en tant que @${profile.login}.`);
      if (saved) await loadRepos(saved);
    } catch (err) {
      const { message } = toMessage(err);
      setAuthError(message);
      log(`GitHub: connexion refusée — ${message}`);
    } finally {
      setIsConnecting(false);
    }
  };

  const selectRepo = (fullName: string) => {
    setSelectedRepoName(fullName);
    saveSelectedRepo(fullName);
    log(`GitHub: dépôt cible → ${fullName}.`);
  };

  const changeTokenInput = (value: string) => {
    setTokenInput(value);
    if (authError) setAuthError(null);
  };

  return {
    token,
    isConnected: token !== null,
    user,
    repos,
    selectedRepo: repos.find((r) => r.fullName === selectedRepoName) ?? null,
    tokenInput,
    isConnecting,
    isLoadingRepos,
    authError,
    reposError,
    changeTokenInput,
    connect,
    disconnect: () => disconnect(),
    selectRepo,
  };
}
