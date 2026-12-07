import { useEffect, useRef, useState } from "react";
import { ReactCodeMirrorRef } from "@uiw/react-codemirror";
import { ThemeProvider, ThemeName } from "./theme/ThemeProvider";
import { TopBar, ActiveTab } from "./components/TopBar";
import { FileTree } from "./components/FileTree";
import { CodeEditor } from "./components/CodeEditor";
import { FloatingIsland } from "./components/FloatingIsland";
import { GitHubPanel } from "./components/GitHubPanel";
import { TerminalView } from "./components/TerminalView";
import { SettingsView } from "./components/SettingsView";
import { FileNode, findFileById, updateFileContent } from "./services/mockFileSystem";
import {
  selectSmartBlockInEditor,
  selectAllInEditor,
  copyFromEditor,
  pasteIntoEditor,
} from "./services/editorActions";
import {
  INITIAL_LOGS,
  BuildStatus,
  TerminalLog,
  createLog,
} from "./services/mockGitHubService";
import { useGithubSession } from "./services/useGithubSession";
import { useGithubActions } from "./services/useGithubActions";
import "./App.css";

export function App() {
  const [activeTheme, setActiveTheme] = useState<ThemeName>("carbon");
  const [activeTab, setActiveTab] = useState<ActiveTab>("editor");
  const [fileTree, setFileTree] = useState<FileNode[]>([]);
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [isIslandPinned, setIsIslandPinned] = useState<boolean>(true);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState<boolean>(false);
  const [islandFeedback, setIslandFeedback] = useState<string | null>(null);
  const [clipboardText, setClipboardText] = useState<string>("");
  const [commitMessage, setCommitMessage] = useState<string>("");
  const [buildStatus, setBuildStatus] = useState<BuildStatus>("Ready");
  const [logs, setLogs] = useState<TerminalLog[]>(INITIAL_LOGS);

  const editorRef = useRef<ReactCodeMirrorRef | null>(null);
  const activeFile = activeFileId ? findFileById(fileTree, activeFileId) : null;

  useEffect(() => {
    window.history.replaceState({ tab: "editor" }, "");
    const onPopState = (e: PopStateEvent) => {
      const nextTab = (e.state?.tab as ActiveTab) || "editor";
      setActiveTab(nextTab);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigateTab = (tab: ActiveTab) => {
    if (tab !== activeTab) {
      window.history.pushState({ tab }, "");
      setActiveTab(tab);
    }
  };

  const notifyIsland = (msg: string) => {
    setIslandFeedback(msg);
    window.setTimeout(() => setIslandFeedback(null), 1400);
  };

  const pushLog = (source: TerminalLog["source"], message: string) => {
    setLogs((prev) => [...prev, createLog(source, message)]);
  };

  const github = useGithubSession((message) => pushLog("GIT", message));
  const githubActions = useGithubActions({
    token: github.token,
    repo: github.selectedRepo,
    fileTree,
    setFileTree,
    setActiveFileId,
    commitMessage,
    setCommitMessage,
    setBuildStatus,
    log: pushLog,
  });

  const handleSelectFile = (fileId: string) => {
    setActiveFileId(fileId);
    navigateTab("editor");
    const chosen = findFileById(fileTree, fileId);
    if (chosen) {
      if (chosen.content === undefined) {
        void githubActions.loadFile(chosen);
      } else {
        pushLog("FS", `Ouvert ${chosen.path}`);
      }
    }
  };

  const handleSelectRepo = (fullName: string) => {
    if (fullName !== github.selectedRepo?.fullName) {
      githubActions.resetWorkspace();
    }
    github.selectRepo(fullName);
  };

  const handleDisconnect = () => {
    githubActions.resetWorkspace();
    github.disconnect();
  };

  const handleToggleKeyboard = () => {
    setIsKeyboardOpen((prev) => {
      const next = !prev;
      notifyIsland(next ? "Clavier activé" : "Clavier masqué");
      if (next) {
        setTimeout(() => {
          editorRef.current?.view?.focus();
        }, 50);
      }
      return next;
    });
  };

  return (
    <ThemeProvider theme={activeTheme} onChangeTheme={setActiveTheme}>
      <TopBar activeTab={activeTab} onSelectTab={navigateTab} />

      {activeTab === "explorer" && (
        <FileTree
          nodes={fileTree}
          activeFileId={activeFile?.id ?? null}
          onSelectFile={handleSelectFile}
        />
      )}

      {activeTab === "editor" && (
        <>
          <CodeEditor
            filePath={activeFile?.path ?? null}
            language={activeFile?.language}
            code={activeFile?.content ?? ""}
            onChange={(code) => {
              if (activeFile) {
                setFileTree((prev) => updateFileContent(prev, activeFile.id, code));
              }
            }}
            editorRef={editorRef}
            isKeyboardOpen={isKeyboardOpen}
            isLoading={githubActions.isLoadingFile}
            hasWorkspaceFiles={fileTree.length > 0}
          />
          {activeFile && activeFile.content !== undefined && (
            <FloatingIsland
              isPinned={isIslandPinned}
              onTogglePin={() => setIsIslandPinned((p) => !p)}
              onSelectSmartBlock={() =>
                notifyIsland(
                  selectSmartBlockInEditor(editorRef.current?.view, activeFile.content ?? "")
                )
              }
              onSelectAll={() =>
                notifyIsland(
                  selectAllInEditor(editorRef.current?.view, activeFile.content ?? "")
                )
              }
              onCopy={async () => {
                const res = await copyFromEditor(
                  editorRef.current?.view,
                  activeFile.content ?? ""
                );
                setClipboardText(res.copied);
                notifyIsland(res.label);
              }}
              onPaste={async () => {
                const label = await pasteIntoEditor(editorRef.current?.view, clipboardText);
                notifyIsland(label);
              }}
              onToggleKeyboard={handleToggleKeyboard}
              isKeyboardOpen={isKeyboardOpen}
              feedbackText={islandFeedback}
            />
          )}
        </>
      )}

      {activeTab === "github" && (
        <GitHubPanel
          isConnected={github.isConnected}
          login={{
            tokenInput: github.tokenInput,
            isLoading: github.isConnecting,
            errorMessage: github.authError,
            onChangeTokenInput: github.changeTokenInput,
            onSubmit: github.connect,
          }}
          userLogin={github.user?.login ?? null}
          repos={github.repos}
          selectedRepo={github.selectedRepo}
          isLoadingRepos={github.isLoadingRepos}
          reposError={github.reposError}
          onSelectRepo={handleSelectRepo}
          onDisconnect={handleDisconnect}
          commitMessage={commitMessage}
          onChangeCommitMessage={setCommitMessage}
          buildStatus={buildStatus}
          onPull={githubActions.pull}
          onCommit={githubActions.commit}
          onPush={githubActions.push}
          onBuildApk={githubActions.buildApk}
        />
      )}

      {activeTab === "terminal" && (
        <TerminalView logs={logs} onClearLogs={() => setLogs([])} />
      )}

      {activeTab === "settings" && (
        <SettingsView
          activeTheme={activeTheme}
          onSelectTheme={setActiveTheme}
          isIslandPinned={isIslandPinned}
          onToggleIslandPin={() => setIsIslandPinned((p) => !p)}
        />
      )}
    </ThemeProvider>
  );
}

export default App;
