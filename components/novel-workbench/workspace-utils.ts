export function getWorkspaceName(workspacePath: string) {
  return workspacePath.split(/[\\/]/).filter(Boolean).at(-1) || workspacePath
}
