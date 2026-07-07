export {}

declare global {
  interface Window {
    novelDesktop?: {
      platform: NodeJS.Platform
      selectWorkspaceDir: () => Promise<string | null>
      selectTxtFile: (workspacePath?: string) => Promise<string | null>
      openPath: (targetPath?: string) => Promise<boolean>
    }
  }
}
