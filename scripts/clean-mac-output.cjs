const path = require("node:path")

const fs = require("fs-extra")

const rootDir = path.join(__dirname, "..")

async function cleanMacOutput() {
  await fs.remove(path.join(rootDir, "dist", "mac-arm64"))
  await fs.remove(path.join(rootDir, "dist", "HandyNovel-0.0.1-arm64.dmg"))
  await fs.remove(path.join(rootDir, "dist", "HandyNovel-0.0.1-arm64.dmg.blockmap"))
  await fs.remove(path.join(rootDir, "dist", "HandyNovel-0.0.1-arm64-mac.zip"))
  await fs.remove(path.join(rootDir, "dist", "HandyNovel-0.0.1-arm64-mac.zip.blockmap"))
  await fs.remove(path.join(rootDir, "HandyNovel-mac-arm64.dmg"))
  await fs.remove(path.join(rootDir, "HandyNovel-mac-arm64.zip"))
}

cleanMacOutput().catch((error) => {
  console.error(error)
  process.exit(1)
})
