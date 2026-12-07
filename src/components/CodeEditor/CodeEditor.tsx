import React, { useMemo } from "react";
import CodeMirror, { ReactCodeMirrorRef, EditorView } from "@uiw/react-codemirror";
import { javascript } from "@codemirror/lang-javascript";
import { css } from "@codemirror/lang-css";
import { markdown } from "@codemirror/lang-markdown";
import { json } from "@codemirror/lang-json";
import { oneDark } from "@codemirror/theme-one-dark";
import { FileLanguage } from "../../services/mockFileSystem";
import styles from "./CodeEditor.module.css";

export interface CodeEditorProps {
  filePath: string | null;
  language?: FileLanguage;
  code: string;
  onChange: (newCode: string) => void;
  editorRef: React.RefObject<ReactCodeMirrorRef | null>;
  isKeyboardOpen?: boolean;
  isLoading?: boolean;
  hasWorkspaceFiles?: boolean;
}

export const CodeEditor: React.FC<CodeEditorProps> = ({
  filePath,
  language,
  code,
  onChange,
  editorRef,
  isKeyboardOpen = false,
  isLoading = false,
  hasWorkspaceFiles = false,
}) => {
  const extensions = useMemo(() => {
    const baseExtensions = [
      EditorView.contentAttributes.of({
        inputmode: isKeyboardOpen ? "text" : "none",
      }),
    ];

    switch (language) {
      case "tsx":
      case "ts":
        baseExtensions.push(javascript({ jsx: true, typescript: true }));
        break;
      case "css":
        baseExtensions.push(css());
        break;
      case "md":
        baseExtensions.push(markdown());
        break;
      case "json":
        baseExtensions.push(json());
        break;
      default:
        break;
    }

    return baseExtensions;
  }, [language, isKeyboardOpen]);

  if (!filePath) {
    return (
      <section className={styles.editorContainer} aria-label="Éditeur de code">
        <div className={styles.emptyState}>
          <span className={styles.emptyTitle}>
            {hasWorkspaceFiles ? "Aucun fichier ouvert" : "Éditeur vide"}
          </span>
          <p className={styles.emptyHint}>
            {hasWorkspaceFiles
              ? "Ouvrez un fichier depuis l'Explorateur pour afficher son contenu."
              : "Sélectionnez un dépôt dans l'onglet GitHub et lancez un Pull."}
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className={styles.editorContainer} aria-label="Éditeur de code">
      <div className={styles.fileBanner}>
        <span className={styles.filePath}>{filePath}</span>
        {language && <span className={styles.langBadge}>{language}</span>}
      </div>

      {isLoading ? (
        <div className={styles.emptyState}>
          <span className={styles.emptyTitle}>Chargement…</span>
          <p className={styles.emptyHint}>{filePath}</p>
        </div>
      ) : (
        <div className={styles.cmWrapper}>
          <CodeMirror
            ref={editorRef}
            value={code}
            height="100%"
            theme={oneDark}
            extensions={extensions}
            onChange={onChange}
            basicSetup={{
              lineNumbers: true,
              foldGutter: false,
              highlightActiveLine: true,
              bracketMatching: true,
              autocompletion: true,
            }}
          />
        </div>
      )}
    </section>
  );
};
