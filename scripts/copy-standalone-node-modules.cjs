const path = require("node:path")

const fs = require("fs-extra")

exports.default = async function copyStandaloneNodeModules(context) {
  const source = path.join(context.packager.projectDir, ".next", "standalone", "node_modules")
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

  await fs.copy(source, target, { overwrite: true, dereference: true })
}
