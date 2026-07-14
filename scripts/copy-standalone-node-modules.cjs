const path = require("node:path")

const fs = require("fs-extra")

exports.default = async function copyStandaloneNodeModules(context) {
  const source = path.join(
    context.packager.projectDir,
    ".next",
    "standalone",
    "node_modules"
  )
  const pnpmStore = path.join(source, ".pnpm")
  const resourcesDir =
    context.electronPlatformName === "darwin"
      ? path.join(
          context.appOutDir,
          `${context.packager.appInfo.productFilename}.app`,
          "Contents",
          "Resources"
        )
      : path.join(context.appOutDir, "resources")
  const target = path.join(
    resourcesDir,
    "app.asar.unpacked",
    ".next",
    "standalone",
    "node_modules"
  )

  if (!(await fs.pathExists(source))) {
    throw new Error(`Standalone node_modules not found: ${source}`)
  }

  // Top-level package links are dereferenced below, so copying pnpm's backing
  // store as well would package the same runtime dependencies twice.
  await fs.copy(source, target, {
    overwrite: true,
    dereference: true,
    filter: (sourcePath) =>
      sourcePath !== pnpmStore &&
      !sourcePath.startsWith(`${pnpmStore}${path.sep}`),
  })
}
