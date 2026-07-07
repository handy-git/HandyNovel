const path = require("node:path")

const fs = require("fs-extra")

const rootDir = path.join(__dirname, "..")
const distDir = path.join(rootDir, "dist")
const targets = [
  { ext: ".dmg", name: "HandyNovel-mac-arm64.dmg" },
  { ext: ".zip", name: "HandyNovel-mac-arm64.zip" },
]

async function copyArtifacts() {
  if (!(await fs.pathExists(distDir))) {
    console.log("No dist directory found.")
    return
  }

  const files = await fs.readdir(distDir)

  for (const target of targets) {
    const file = files.find(
      (item) => item.includes("HandyNovel") && item.endsWith(target.ext)
    )

    if (!file) {
      continue
    }

    await fs.copy(path.join(distDir, file), path.join(rootDir, target.name))
    console.log(`Copied ${target.name}`)
  }
}

copyArtifacts().catch((error) => {
  console.error(error)
  process.exit(1)
})
