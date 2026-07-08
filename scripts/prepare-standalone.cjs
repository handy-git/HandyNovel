const path = require("node:path")

const fs = require("fs-extra")

const rootDir = path.join(__dirname, "..")
const standaloneDir = path.join(rootDir, ".next", "standalone")
const staticSource = path.join(rootDir, ".next", "static")
const staticTarget = path.join(standaloneDir, ".next", "static")
const publicSource = path.join(rootDir, "public")
const publicTarget = path.join(standaloneDir, "public")
const nextServerRuntimeSource = path.join(
  rootDir,
  "node_modules",
  "next",
  "dist",
  "compiled",
  "next-server"
)
const nextServerRuntimeTarget = path.join(
  standaloneDir,
  "node_modules",
  "next",
  "dist",
  "compiled",
  "next-server"
)

async function prepareStandalone() {
  await removeBundledLocalState()
  await fs.copy(staticSource, staticTarget)
  await copyAppRouteRuntimes()

  if (await fs.pathExists(publicSource)) {
    await fs.copy(publicSource, publicTarget)
  }

  console.log("Standalone assets prepared.")
}

async function removeBundledLocalState() {
  const entries = await fs.readdir(standaloneDir).catch(() => [])

  // Next standalone tracing can pick up root release artifacts when they exist.
  // Remove them here so future installers do not contain older installers.
  await Promise.all(
    entries
      .filter((entry) => /^HandyNovel-.*\.(dmg|zip)$/.test(entry))
      .map((entry) => fs.remove(path.join(standaloneDir, entry)))
  )
}

async function copyAppRouteRuntimes() {
  const files = await fs.readdir(nextServerRuntimeSource)
  await fs.ensureDir(nextServerRuntimeTarget)

  // Check if source and target are the same path (e.g. due to symlinks)
  const sourceResolved = await fs.realpath(nextServerRuntimeSource)
  const targetResolved = await fs.realpath(nextServerRuntimeTarget)
  if (sourceResolved === targetResolved) {
    console.log("Skipping app-route runtime copy (source and target are the same)")
    return
  }

  await Promise.all(
    files
      .filter((file) => /^app-route.*\.runtime\.prod\.js$/.test(file))
      .map((file) =>
        fs.copy(
          path.join(nextServerRuntimeSource, file),
          path.join(nextServerRuntimeTarget, file)
        )
      )
  )
}

prepareStandalone().catch((error) => {
  console.error(error)
  process.exit(1)
})
