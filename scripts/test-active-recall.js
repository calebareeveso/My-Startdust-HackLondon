/**
 * Standalone test for Active Recall tools (question_user_recall, check_user_recall_answer).
 * Run from the project root:
 *   node scripts/test-active-recall.js
 */

const fs = require('fs')
const path = require('path')

// Load NEXT_PUBLIC_GEMINI_API_KEY from renderer/.env
const envPath = path.join(__dirname, '../renderer/.env')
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

const { addKnowledge, retrieveKnowledge } = require('../main/services/knowledge.js')
const { generateText } = require('../main/services/gemini.js')

const DB_PATH = path.join(__dirname, '../test_knowledge_base.json')

// Helper simulating home.jsx's tool: question_user_recall
async function simulate_question_user_recall(topic) {
  console.log(`\n=== Testing [question_user_recall] (Topic: ${topic}) ===`)
  const results = await retrieveKnowledge(topic, 3, DB_PATH)
  const notesText = results && results.length > 0 
    ? results.map(r => r.text).join('\n') 
    : 'No local notes found on this topic.'

  const prompt = `Using these notes: ${notesText}\n\nGenerate ONE challenging short-answer question for a university student about "${topic}". DO NOT provide the answer.`
  console.log('--- Sending to Gemini API ---')
  const question = await generateText(prompt)
  console.log('--- Gemini returned ---\n', question)
  return question
}

// Helper simulating home.jsx's tool: check_user_recall_answer
async function simulate_check_user_recall_answer(user_answer) {
  console.log(`\n=== Testing [check_user_recall_answer] (Answer: ${user_answer}) ===`)
  const results = await retrieveKnowledge(user_answer, 3, DB_PATH)
  const factsText = results && results.length > 0
    ? results.map(r => r.text).join('\n')
    : 'No relevant facts found for verification.'

  const prompt = `Correct Knowledge: ${factsText}\n\nUser's Answer: ${user_answer}\n\nCompare them. If the user is fundamentally correct, respond EXACTLY starting with "Correct answer: " followed by a clear explanation. If incorrect, respond EXACTLY starting with "Incorrect answer: " followed by a clear explanation. Keep it concise for voice output.`
  console.log('--- Sending to Gemini API ---')
  const evaluation = await generateText(prompt)
  console.log('--- Gemini returned ---\n', evaluation)
  return evaluation
}

async function run() {
  console.log('=== Active Recall Flow Test ===\n')

  // Clean up any previous test file
  if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH)

  // 1. Add some knowledge entries about programming
  console.log('📥 Adding knowledge entries about programming...\n')

  await addKnowledge('React is a declarative, efficient, and flexible JavaScript library for building user interfaces.', DB_PATH)
  await addKnowledge('A React component can be defined as a JavaScript function or class that optionally accepts inputs called "props" and returns a React element that describes how a section of the UI should appear.', DB_PATH)
  await addKnowledge("Node.js is an open-source, cross-platform JavaScript runtime environment that executes JavaScript code outside a web browser.", DB_PATH)
  await addKnowledge('In JavaScript, promises are used to handle asynchronous operations. They represent a value that might be available now, or in the future, or never.', DB_PATH)
 await addKnowledge('OOP uses objects to store data and methods that operate on that data. while FP uses functions to store data and methods that operate on that data.', DB_PATH)
  console.log('Added programming notes.')

  // 2. Ask a question about programming
  const question = await simulate_question_user_recall('programming')

  // 3. Provide a CORRECT answer
  console.log('\n💬 Simulating a CORRECT user answer to the question...')
  await simulate_check_user_recall_answer('React is a library for building UIs, and components return React elements based on props.')

  // 4. Provide an INCORRECT answer
  console.log('\n💬 Simulating an INCORRECT user answer to the question...')
  await simulate_check_user_recall_answer('React is a database used to store information on the backend server.')

  console.log('\n💬 Simulating another INCORRECT user answer...')
  await simulate_check_user_recall_answer('Node.js is a frontend styling framework like CSS.')
  
  console.log('\n💬 Simulating another CORRECT user answer...')
  await simulate_check_user_recall_answer('Promises handle async operations in javascript, representing future values.')

  // Clean up test file
  if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH)
  console.log('\n✅ Done. Test DB cleaned up.')
}

run().catch(err => {
  console.error('Test failed:', err)
  process.exit(1)
})
