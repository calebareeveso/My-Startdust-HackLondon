/**
 * Standalone test for add/retrieve knowledge services.
 * Run from the project root:
 *   node test-knowledge.js
 */

const fs = require('fs')
const path = require('path')

// Load NEXT_PUBLIC_GEMINI_API_KEY from renderer/.env
const envPath = path.join(__dirname, 'renderer', '.env')
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, 'utf-8')
    .split('\n')
    .forEach(line => {
      const [key, ...rest] = line.trim().split('=')
      if (key && rest.length) process.env[key] = rest.join('=')
    })
}

if (!process.env.NEXT_PUBLIC_GEMINI_API_KEY) {
  console.error('ERROR: NEXT_PUBLIC_GEMINI_API_KEY not found in renderer/.env')
  process.exit(1)
}

const { addKnowledge, retrieveKnowledge } = require('./main/services/knowledge')

const DB_PATH = path.join(__dirname, 'test_knowledge_base.json')

async function run() {
  console.log('=== Knowledge Base Test ===\n')

  // Clean up any previous test file
  if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH)

  // 1. Add some knowledge entries
  console.log('📥 Adding knowledge entries...\n')

  const r1 = await addKnowledge('My favorite color is blue.', DB_PATH)
  console.log('Added:', r1)

  const r2 = await addKnowledge('I was born in San Francisco in 1990.', DB_PATH)
  console.log('Added:', r2)

  const r3 = await addKnowledge('I prefer dark roast coffee in the morning.', DB_PATH)
  console.log('Added:', r3)

  // 2. Retrieve with a related query
  console.log('\n🔍 Querying: "what is my favorite color?"\n')
  const results = await retrieveKnowledge('what is my favorite color?', 2, DB_PATH)
  results.forEach((r, i) => {
    console.log(`  [${i + 1}] score=${r.score.toFixed(4)}  "${r.text}"`)
  })

  console.log('\n🔍 Querying: "where am I from?"\n')
  const results2 = await retrieveKnowledge('where am I from?', 2, DB_PATH)
  results2.forEach((r, i) => {
    console.log(`  [${i + 1}] score=${r.score.toFixed(4)}  "${r.text}"`)
  })

  // Clean up test file
  if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH)
  console.log('\n✅ Done. Test DB cleaned up.')
}

run().catch(err => {
  console.error('Test failed:', err)
  process.exit(1)
})
