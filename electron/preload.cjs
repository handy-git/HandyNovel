const { contextBridge, ipcRenderer } = require("electron")

contextBridge.exposeInMainWorld("novelDesktop", {
  platform: process.platform,
  selectWorkspaceDir: () => ipcRenderer.invoke("workspace:selectDir"),
  selectTxtFile: (workspacePath) =>
    ipcRenderer.invoke("workspace:selectTxt", workspacePath),
  openPath: (targetPath) => ipcRenderer.invoke("workspace:openPath", targetPath),
})
