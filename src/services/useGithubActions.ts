import { useEffect, useRef, useState } from "react";
import {
  GithubApiError,
  GithubRepo,
  dispatchWorkflow,
  getFileContent,
  getLatestRun,
  getRepoTree,
  getRunArtifacts,
  putFileContent,
} from "./githubApi";
import {
  FileNode,
  buildFileTreeFromPaths,
  listFiles,
  updateFileContent,
} from "./mockFileSystem";
import { BuildStatus, TerminalLog } from "./mockGitHubService";

/** Workflow GitHub Actions qui produit l'APK (doit avoir le déclencheur workflow_dispatch). */
export const APK_WORKFLOW_ID = "build-apk.yml";

const POLL_INTERVAL_MS = 5000;
const MAX_POLLS = 180; // 15 minutes

type LogFn = (source: TerminalLog["source"], message: string) => void;

interface PendingCommit {
  message: string;
  paths: string[];
}

export interface GithubActionsParams {
  token: string | null;
  repo: GithubRepo | null;
  fileTree: FileNode[];
  setFileTree: (updater: FileNode[] | ((prev: FileNode[]) => FileNode[])) => void;
  setActiveFileId: (id: string | null) => void;
  commitMessage: string;
  setCommitMessage: (message: string) => void;
  setBuildStatus: (status: BuildStatus) => void;
  log: LogFn;
}

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function describe(err: unknown): string {
  if (err instanceof GithubApiError) {
    return err.details ? `${err.message} — ${err.details}` : err.message;
  }
  return "Erreur inattendue.";
}

function formatSize(bytes: number): string {
  return bytes > 1048576
    ? `${(bytes / 1048576).toFixed(1)} Mo`
    : `${Math.max(1, Math.round(bytes / 1024))} Ko`;
}

/** Pull (arborescence) / Ouverture paresseuse / Commit / Push / Compiler APK. */
export function useGithubActions(params: GithubActionsParams) {
  const { token, repo, setFileTree, setActiveFileId, setCommitMessage, setBuildStatus, log } =
    params;

  const [isLoadingFile, setIsLoadingFile] = useState(false);

  const treeRef = useRef(params.fileTree);
  treeRef.current = params.fileTree;

  // Dernier contenu synchronisé avec GitHub : sert à détecter les fichiers modifiés.
  const baselineRef = useRef<Record<string, string>>({});
  const pendingRef = useRef<PendingCommit | null>(null);
  const syncBusyRef = useRef(false);
  const buildBusyRef = useRef(false);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const getContext = () => {
    if (!token || !repo) {
      log("GIT", "Action impossible : aucun dépôt GitHub sélectionné.");
      setBuildStatus("Error");
      return null;
    }
    return { token, fullName: repo.fullName, branch: repo.defaultBranch };
  };

  const resetWorkspace = () => {
    setFileTree([]);
    setActiveFileId(null);
    baselineRef.current = {};
    pendingRef.current = null;
    setCommitMessage("");
    setBuildStatus("Ready");
    setIsLoadingFile(false);
  };

  const dirtyFiles = () =>
    listFiles(treeRef.current).filter(
      (f) => f.content !== undefined && f.content !== (baselineRef.current[f.path] ?? "")
    );

  const pull = async () => {
    const ctx = getContext();
    if (!ctx) return;
    if (syncBusyRef.current) return log("GIT", "Une opération Git est déjà en cours.");
    syncBusyRef.current = true;
    setBuildStatus("Pulling...");
    log("GIT", `Pull ${ctx.fullName}@${ctx.branch} — récupération de l'arborescence…`);

    try {
      const tree = await getRepoTree(ctx.token, ctx.fullName, ctx.branch);
      const nodes = buildFileTreeFromPaths(tree.paths);

      baselineRef.current = {};
      pendingRef.current = null;
      setActiveFileId(null);
      setFileTree(nodes);
      setBuildStatus("Ready");

      log("GIT", `Arborescence chargée : ${tree.paths.length} fichier(s) sur ${ctx.branch}.`);
      if (tree.truncated) {
        log("GIT", "⚠ Dépôt volumineux : l'arborescence renvoyée par GitHub est tronquée.");
      }
    } catch (err) {
      setBuildStatus("Error");
      log("GIT", `Pull interrompu : ${describe(err)}`);
    } finally {
      syncBusyRef.current = false;
    }
  };

  const loadFile = async (file: FileNode) => {
    if (file.content !== undefined) return;
    const ctx = getContext();
    if (!ctx) return;

    setIsLoadingFile(true);
    log("FS", `Chargement de ${file.path}…`);
    try {
      const remote = await getFileContent(ctx.token, ctx.fullName, file.path, ctx.branch);
      baselineRef.current[file.path] = remote.content;
      setFileTree((prev) => updateFileContent(prev, file.id, remote.content));
      log("FS", `Ouvert ${file.path}`);
    } catch (err) {
      log("FS", `Impossible de charger ${file.path} : ${describe(err)}`);
    } finally {
      setIsLoadingFile(false);
    }
  };

  const commit = () => {
    const message = params.commitMessage.trim();
    if (!message) {
      setBuildStatus("Error");
      return log("GIT", "Commit refusé : le message de commit est vide.");
    }
    const changed = dirtyFiles().map((f) => f.path);
    const alreadyPending = pendingRef.current?.paths ?? [];
    const paths = Array.from(new Set([...alreadyPending, ...changed]));
    if (paths.length === 0) return log("GIT", "Rien à committer : aucune modification locale.");

    pendingRef.current = { message, paths };
    setCommitMessage("");
    setBuildStatus("Committed");
    log("GIT", `git commit -m "${message}" — ${paths.length} fichier(s) : ${paths.join(", ")}`);
  };

  const push = async () => {
    const ctx = getContext();
    if (!ctx) return;
    const pending = pendingRef.current;
    if (!pending) return log("GIT", "Rien à pousser : faites d'abord un Commit.");
    if (syncBusyRef.current) return log("GIT", "Une opération Git est déjà en cours.");
    syncBusyRef.current = true;
    setBuildStatus("Pushing...");
    log("GIT", `git push ${ctx.fullName}@${ctx.branch} — ${pending.paths.length} fichier(s)…`);

    let remaining = [...pending.paths];
    try {
      for (const path of pending.paths) {
        const node = listFiles(treeRef.current).find((f) => f.path === path);
        if (!node || node.content === undefined) {
          remaining = remaining.filter((p) => p !== path);
          continue;
        }

        let sha: string | undefined;
        let remoteContent: string | undefined;
        try {
          const remote = await getFileContent(ctx.token, ctx.fullName, path, ctx.branch);
          sha = remote.sha;
          remoteContent = remote.content;
        } catch (err) {
          if (!(err instanceof GithubApiError && err.kind === "not_found")) throw err;
        }

        if (remoteContent === node.content) {
          baselineRef.current[path] = node.content;
          remaining = remaining.filter((p) => p !== path);
          log("GIT", `= ${path} : déjà à jour sur GitHub.`);
          continue;
        }

        const result = await putFileContent(ctx.token, ctx.fullName, path, {
          message: pending.message,
          content: node.content,
          branch: ctx.branch,
          sha,
        });
        baselineRef.current[path] = node.content;
        remaining = remaining.filter((p) => p !== path);
        log(
          "GIT",
          `↑ ${path} → commit ${result.commitSha.slice(0, 7)}${sha ? "" : " (nouveau fichier)"}`
        );
      }
      pendingRef.current = null;
      setBuildStatus("Ready");
      log("GIT", `Push terminé sur ${ctx.branch}.`);
    } catch (err) {
      pendingRef.current =
        remaining.length > 0 ? { message: pending.message, paths: remaining } : null;
      setBuildStatus("Error");
      log("GIT", `Push interrompu : ${describe(err)}`);
      if (remaining.length > 0) log("GIT", `${remaining.length} fichier(s) restent à pousser.`);
    } finally {
      syncBusyRef.current = false;
    }
  };

  const buildApk = async () => {
    const ctx = getContext();
    if (!ctx) return;
    if (buildBusyRef.current) return log("CLOUD", "Une compilation est déjà en cours.");
    buildBusyRef.current = true;
    setBuildStatus("Building APK...");

    try {
      const previousRun = await getLatestRun(ctx.token, ctx.fullName, ctx.branch).catch(() => null);
      log("CLOUD", `Déclenchement de ${APK_WORKFLOW_ID} sur ${ctx.fullName}@${ctx.branch}…`);

      try {
        await dispatchWorkflow(ctx.token, ctx.fullName, APK_WORKFLOW_ID, ctx.branch);
      } catch (err) {
        if (err instanceof GithubApiError && err.kind === "not_found") {
          throw new Error(`Workflow ${APK_WORKFLOW_ID} introuvable sur ${ctx.branch}.`);
        }
        if (err instanceof GithubApiError && err.kind === "validation") {
          throw new Error(
            `${APK_WORKFLOW_ID} n'a pas de déclencheur workflow_dispatch. ${err.details ?? ""}`
          );
        }
        throw err;
      }
      log("CLOUD", "Workflow déclenché (204). Attente de l'exécution…");

      let lastStatus = "";
      let runId: number | null = null;
      for (let i = 0; i < MAX_POLLS && aliveRef.current; i++) {
        await sleep(POLL_INTERVAL_MS);
        const run = await getLatestRun(ctx.token, ctx.fullName, ctx.branch);
        if (!run || run.id === previousRun?.id) continue;

        if (runId === null) {
          runId = run.id;
          log("CLOUD", `Exécution #${run.id} : ${run.htmlUrl}`);
        }
        if (run.status !== lastStatus) {
          lastStatus = run.status;
          log(
            "CLOUD",
            `Statut du build : ${run.status}${run.conclusion ? ` (${run.conclusion})` : ""}`
          );
        }
        if (run.status !== "completed") continue;

        if (run.conclusion !== "success") {
          setBuildStatus("Build Failed");
          return log(
            "CLOUD",
            `Build terminé en échec (${run.conclusion ?? "inconnu"}) : ${run.htmlUrl}`
          );
        }

        const artifacts = (await getRunArtifacts(ctx.token, ctx.fullName, run.id)).filter(
          (a) => !a.expired
        );
        const apk = artifacts.find((a) => /apk/i.test(a.name)) ?? artifacts[0];
        if (!apk) {
          setBuildStatus("Build Failed");
          return log("CLOUD", "Build réussi mais aucun artefact disponible.");
        }
        setBuildStatus("APK Ready");
        log("CLOUD", `APK prêt : ${apk.name} (${formatSize(apk.sizeInBytes)})`);
        log("CLOUD", `Téléchargement (authentification requise) : ${apk.downloadUrl}`);
        return;
      }

      if (aliveRef.current) {
        setBuildStatus("Error");
        log("CLOUD", "Surveillance arrêtée : l'exécution n'a pas abouti dans les 15 minutes.");
      }
    } catch (err) {
      setBuildStatus("Error");
      log(
        "CLOUD",
        `Compilation interrompue : ${
          err instanceof Error && !(err instanceof GithubApiError) ? err.message : describe(err)
        }`
      );
    } finally {
      buildBusyRef.current = false;
    }
  };

  return { pull, loadFile, commit, push, buildApk, resetWorkspace, isLoadingFile };
}
