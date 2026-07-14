const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  shell,
  utilityProcess,
} = require("electron")
const fs = require("node:fs")
const http = require("node:http")
const net = require("node:net")
const path = require("node:path")

let mainWindow
let nextProcess
let isQuitting = false

const configDir = path.join(app.getPath("home"), ".handy-novel")
const runtimeDir = path.join(app.getPath("temp"), "HandyNovel运行缓存")
fs.mkdirSync(configDir, { recursive: true })
fs.mkdirSync(runtimeDir, { recursive: true })
app.setPath("userData", runtimeDir)
process.env.NOVEL_CONFIG_DIR = configDir

async function createWindow() {
  const appUrl = process.env.ELECTRON_START_URL ?? (await startNextServer())
  const iconPath = getAppIconPath()
  const windowOptions = {
    width: 1320,
    height: 860,
    minWidth: 1080,
    minHeight: 720,
    title: "HandyNovel",
    backgroundColor: "#0a0a0a",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  }
  if (process.platform !== "darwin") {
    windowOptions.icon = iconPath
  }

  mainWindow = new BrowserWindow(windowOptions)

  mainWindow.on("closed", () => {
    mainWindow = undefined
  })

  mainWindow.removeMenu()
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: "deny" }
  })
  mainWindow.webContents.on("will-prevent-unload", (event) => {
    const response = dialog.showMessageBoxSync(mainWindow, {
      type: "warning",
      title: "正文尚未保存",
      message: "当前章节有未保存的正文修改。",
      detail: "请选择继续编辑并保存，或放弃修改并关闭窗口。",
      buttons: ["继续编辑", "放弃并关闭"],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    })
    if (response === 1) {
      event.preventDefault()
    }
  })

  await mainWindow.loadURL(appUrl)
}

function getAppIconPath() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "icon.icns")
  }

  const appRoot = path.join(__dirname, "..")
  const standaloneIconPath = path.join(
    appRoot,
    ".next",
    "standalone",
    "public",
    "HandyNovel.icns"
  )

  return fs.existsSync(standaloneIconPath)
    ? standaloneIconPath
    : path.join(appRoot, "public", "HandyNovel.icns")
}

async function startNextServer() {
  const port = Number(process.env.NOVEL_DESKTOP_PORT) || (await getFreePort())
  const appRoot = app.isPackaged
    ? path.join(process.resourcesPath, "app.asar.unpacked")
    : path.join(__dirname, "..")
  const serverPath = path.join(appRoot, ".next", "standalone", "server.js")

  appendStartupLog(`starting server: ${serverPath}`)
  nextProcess = utilityProcess.fork(serverPath, [], {
    cwd: appRoot,
    env: {
      ...process.env,
      HOSTNAME: "127.0.0.1",
      NODE_ENV: "production",
      PORT: String(port),
    },
    serviceName: "HandyNovel Next Server",
    stdio: process.env.NOVEL_DESKTOP_DEBUG ? "inherit" : "pipe",
  })

  nextProcess.stdout?.on("data", (chunk) => {
    appendStartupLog(chunk.toString())
  })
  nextProcess.stderr?.on("data", (chunk) => {
    appendStartupLog(chunk.toString())
  })
  nextProcess.once("error", (type, location, report) => {
    appendStartupLog(`utility process error: ${type} ${location}\n${report}`)
  })
  nextProcess.once("exit", (code) => {
    appendStartupLog(`server exited: ${code}`)
    if (!isQuitting && code !== 0 && mainWindow) {
      dialog.showErrorBox("HandyNovel", "内置服务已停止，请重新打开应用。")
    }
  })

  const url = `http://127.0.0.1:${port}`
  await waitForUrl(url)
  appendStartupLog(`server ready: ${url}`)
  return url
}

function appendStartupLog(message) {
  try {
    const logPath = path.join(configDir, "server.log")
    fs.appendFileSync(logPath, `[${getShanghaiTimestamp()}] ${message}\n`)
  } catch {
    // Logging must not block app startup.
  }
}

function getShanghaiTimestamp() {
  const shanghaiOffset = 8 * 60 * 60 * 1000
  return new Date(Date.now() + shanghaiOffset)
    .toISOString()
    .replace("Z", "+08:00")
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      server.close(() => {
        if (address && typeof address === "object") {
          resolve(address.port)
        } else {
          reject(new Error("Cannot allocate local port"))
        }
      })
    })
  })
}

function waitForUrl(url) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now()
    const tick = () => {
      const request = http.get(url, (response) => {
        response.resume()
        resolve()
      })
      request.on("error", () => {
        if (Date.now() - startedAt > 30000) {
          reject(new Error("Next server startup timeout"))
          return
        }
        setTimeout(tick, 300)
      })
    }
    tick()
  })
}

ipcMain.handle("workspace:selectDir", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "选择小说工作目录",
    properties: ["openDirectory", "createDirectory"],
  })

  return result.canceled ? null : result.filePaths[0]
})

ipcMain.handle("workspace:selectTxt", async (_event, workspacePath) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "选择 TXT 小说",
    defaultPath: workspacePath || undefined,
    properties: ["openFile"],
    filters: [{ name: "TXT", extensions: ["txt"] }],
  })

  return result.canceled ? null : result.filePaths[0]
})

ipcMain.handle("workspace:openPath", async (_event, targetPath) => {
  if (!targetPath) {
    return false
  }

  const error = await shell.openPath(targetPath)

  return !error
})

app.whenReady().then(() => {
  void createWindow().catch(showStartupError)

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow().catch(showStartupError)
    }
  })
})

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit()
  }
})

app.on("will-quit", () => {
  isQuitting = true
  if (nextProcess) {
    nextProcess.kill()
    nextProcess = undefined
  }
})

function showStartupError(error) {
  const message = error instanceof Error ? error.message : String(error)
  appendStartupLog(`startup failed: ${message}`)
  dialog.showErrorBox("HandyNovel 启动失败", `内置服务启动失败：${message}`)
  app.quit()
}
