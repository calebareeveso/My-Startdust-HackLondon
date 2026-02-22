/**
 * Resets the knowledge base by deleting knowledge_base.json.
 * Checks both dev and production userData locations.
 *
 * Run from the project root:
 *   node reset-knowledge.js
 */

const fs = require('fs')
const os = require('os')
const path = require('path')

const APP_NAME = 'my-nextron-app'

// Electron userData paths per platform
function getUserDataPaths() {
  switch (process.platform) {
    case 'darwin':
      return [
        path.join(os.homedir(), 'Library', 'Application Support', APP_NAME),
        path.join(os.homedir(), 'Library', 'Application Support', `${APP_NAME} (development)`),
      ]
    case 'win32':
      return [
        path.join(process.env.APPDATA || '', APP_NAME),
        path.join(process.env.APPDATA || '', `${APP_NAME} (development)`),
      ]
    default: // linux
      return [
        path.join(os.homedir(), '.config', APP_NAME),
        path.join(os.homedir(), '.config', `${APP_NAME} (development)`),
      ]
  }
}

let found = false

for (const dir of getUserDataPaths()) {
  const dbPath = path.join(dir, 'knowledge_base.json')
  if (fs.existsSync(dbPath)) {
    fs.unlinkSync(dbPath)
    console.log(`✅ Deleted: ${dbPath}`)
    found = true
  }
}

if (!found) {
  console.log('ℹ️  No knowledge_base.json found — already clean.')
  getUserDataPaths().forEach(d => console.log('   Checked:', path.join(d, 'knowledge_base.json')))
}
