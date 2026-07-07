const { execFileSync } = require("node:child_process")
const path = require("node:path")

const fs = require("fs-extra")

const rootDir = path.join(__dirname, "..")
const distDir = path.join(rootDir, "dist")
const appPath = path.join(distDir, "mac-arm64", "HandyNovel.app")
const dmgPath = path.join(distDir, "HandyNovel-mac-arm64.dmg")

async function createMacDmg() {
  if (!(await fs.pathExists(appPath))) {
    throw new Error(`App not found: ${appPath}`)
  }

  await fs.remove(dmgPath)
  execFileSync(
    "hdiutil",
    [
      "create",
      "-volname",
      "HandyNovel",
      "-srcfolder",
      appPath,
      "-ov",
      "-format",
      "UDZO",
      dmgPath,
    ],
    { stdio: "inherit" }
  )
  console.log(`Created ${dmgPath}`)

  await fs.remove(path.dirname(appPath))
  await fs.remove(path.join(distDir, "builder-debug.yml"))
  await fs.remove(path.join(distDir, "builder-effective-config.yaml"))
}

createMacDmg().catch((error) => {
  console.error(error)
  process.exit(1)
})
