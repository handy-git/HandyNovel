const path = require("node:path")

const fs = require("fs-extra")

const rootDir = path.join(__dirname, "..")

async function cleanMacOutput() {
  await fs.remove(path.join(rootDir, "dist"))
  await fs.remove(path.join(rootDir, "HandyNovel-mac-arm64.dmg"))
  await fs.remove(path.join(rootDir, "HandyNovel-mac-arm64.zip"))
}

cleanMacOutput().catch((error) => {
  console.error(error)
  process.exit(1)
})
