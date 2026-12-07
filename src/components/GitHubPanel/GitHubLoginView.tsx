import React from "react";
import styles from "./GitHubPanel.module.css";

export interface GitHubLoginViewProps {
  tokenInput: string;
  isLoading: boolean;
  errorMessage: string | null;
  onChangeTokenInput: (value: string) => void;
  onSubmit: () => void;
}

export const GitHubLoginView: React.FC<GitHubLoginViewProps> = ({
  tokenInput,
  isLoading,
  errorMessage,
  onChangeTokenInput,
  onSubmit,
}) => {
  const canSubmit = tokenInput.trim().length > 0 && !isLoading;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (canSubmit) onSubmit();
  };

  return (
    <section className={styles.githubPanel} aria-label="Connexion GitHub">
      <form className={styles.loginCard} onSubmit={handleSubmit}>
        <h2 className={styles.loginTitle}>Connecter votre compte GitHub</h2>
        <p className={styles.loginText}>
          Un Personal Access Token (PAT) est requis pour synchroniser vos dépôts et
          compiler via GitHub Actions.
        </p>

        <input
          type="password"
          className={`${styles.tokenInput} ${errorMessage ? styles.inputError : ""}`}
          placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
          value={tokenInput}
          onChange={(e) => onChangeTokenInput(e.target.value)}
          disabled={isLoading}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-label="Personal Access Token GitHub"
          aria-invalid={errorMessage !== null}
        />

        {errorMessage && (
          <p className={styles.errorText} role="alert">
            {errorMessage}
          </p>
        )}

        <button
          type="submit"
          className={`${styles.fullBtn} ${styles.buildBtn}`}
          disabled={!canSubmit}
          aria-busy={isLoading}
        >
          {isLoading ? (
            <>
              <span className={styles.spinner} aria-hidden="true" />
              Vérification…
            </>
          ) : (
            "Connecter mon GitHub"
          )}
        </button>
      </form>
    </section>
  );
};
