import React from "react";
import { BuildStatus } from "../../services/mockGitHubService";
import { GithubRepo } from "../../services/githubApi";
import { GitHubLoginView, GitHubLoginViewProps } from "./GitHubLoginView";
import styles from "./GitHubPanel.module.css";

export interface GitHubPanelProps {
  isConnected: boolean;
  login: Pick<
    GitHubLoginViewProps,
    "tokenInput" | "isLoading" | "errorMessage" | "onChangeTokenInput" | "onSubmit"
  >;
  userLogin: string | null;
  repos: GithubRepo[];
  selectedRepo: GithubRepo | null;
  isLoadingRepos: boolean;
  reposError: string | null;
  onSelectRepo: (fullName: string) => void;
  onDisconnect: () => void;
  commitMessage: string;
  onChangeCommitMessage: (msg: string) => void;
  buildStatus: BuildStatus;
  onPull: () => void;
  onCommit: () => void;
  onPush: () => void;
  onBuildApk: () => void;
}

export const GitHubPanel: React.FC<GitHubPanelProps> = (props) => {
  const { isConnected, login, selectedRepo, repos, buildStatus } = props;

  if (!isConnected) {
    return <GitHubLoginView {...login} />;
  }

  return (
    <section className={styles.githubPanel} aria-label="Contrôle de version GitHub">
      <button type="button" className={styles.logoutBtn} onClick={props.onDisconnect}>
        {props.userLogin ? `@${props.userLogin} · Déconnexion` : "Déconnexion"}
      </button>

      <div className={styles.headerCard}>
        <div className={styles.repoInfo}>
          <select
            className={styles.repoSelect}
            value={selectedRepo?.fullName ?? ""}
            onChange={(e) => props.onSelectRepo(e.target.value)}
            disabled={props.isLoadingRepos || repos.length === 0}
            aria-label="Dépôt cible"
          >
            {props.isLoadingRepos && <option value="">Chargement des dépôts…</option>}
            {!props.isLoadingRepos && repos.length === 0 && (
              <option value="">Aucun dépôt disponible</option>
            )}
            {repos.map((repo) => (
              <option key={repo.id} value={repo.fullName}>
                {repo.fullName}
                {repo.isPrivate ? " 🔒" : ""}
              </option>
            ))}
          </select>
          <span className={styles.branchName}>
            {selectedRepo ? `origin/${selectedRepo.defaultBranch} · HTTPS` : "Aucun dépôt sélectionné"}
          </span>
        </div>

        <span className={styles.statusBadge}>
          <span className={styles.statusDot} />
          Status: {buildStatus}
        </span>
      </div>

      {props.reposError && (
        <p className={styles.errorText} role="alert">
          {props.reposError}
        </p>
      )}

      <div className={styles.fieldGroup}>
        <label htmlFor="commit-message-input" className={styles.label}>
          Message de commit
        </label>
        <textarea
          id="commit-message-input"
          className={styles.commitInput}
          placeholder="feat(mvp): floating island & carbon theme..."
          value={props.commitMessage}
          onChange={(e) => props.onChangeCommitMessage(e.target.value)}
        />
      </div>

      <div className={styles.buttonStack}>
        <button type="button" className={styles.fullBtn} onClick={props.onPull}>
          Pull
        </button>
        <button type="button" className={styles.fullBtn} onClick={props.onCommit}>
          Commit
        </button>
        <button type="button" className={styles.fullBtn} onClick={props.onPush}>
          Push
        </button>
        <button
          type="button"
          className={`${styles.fullBtn} ${styles.buildBtn}`}
          onClick={props.onBuildApk}
        >
          Compiler APK
        </button>
      </div>
    </section>
  );
};
