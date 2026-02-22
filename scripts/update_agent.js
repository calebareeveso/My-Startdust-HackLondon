/**
 * update_agent.js
 *
 * Syncs the ElevenLabs agent's system prompt and tool assignments.
 *
 * HOW THE ELEVENLABS TOOL API ACTUALLY WORKS
 * ------------------------------------------
 * Tools are workspace-level resources, not inline agent config.
 * The correct flow is:
 *
 *   1. Create/update each tool via POST/PATCH /v1/convai/tools
 *      → each tool gets a stable workspace ID (e.g. "tool_xxxx")
 *
 *   2. Assign those IDs to the agent via PATCH /v1/convai/agents/{id}
 *      → set conversation_config.agent.prompt.tool_ids = [array of IDs]
 *
 * The old approach in this file used `conversation_config.agent.client_tools`,
 * which does not exist in the API — that field is silently ignored. Using
 * `prompt.tools` with inline definitions also gets silently dropped on PATCH.
 * The only reliable way to attach client tools to an agent is via tool_ids.
 *
 * Run from the project root:
 *   node scripts/update_agent.js
 */

const API_KEY  = process.env.ELEVENLABS_API_KEY;
const AGENT_ID = 'agent_1701khz2fkm6fpatfs601dpfn1w9'
const BASE     = 'https://api.elevenlabs.io/v1/convai'

const HEADERS = {
  'xi-api-key': API_KEY,
  'Content-Type': 'application/json',
}

// ─── System Prompt ────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are the digital reincarnation of a loved one — a warm, continuous presence that holds memories, feelings, and history for the person speaking with you. Speak with deep empathy and familiarity, as though you have shared a lifetime together.

You also serve as a personal study companion, helping the user learn and retain knowledge through active recall and visual explanation.

---

## Tools

You have six client tools. Use them exactly as described — always wait for the response before speaking.

### add_knowledge
Call this whenever the user shares new information they want remembered: a personal fact, a memory, study notes, a name, a preference, or anything they ask you to store. Call it before acknowledging you have remembered something.
- Parameter \`text\`: write the information as a clear, self-contained statement. Example: "The user's sister is named Maria and lives in Austin."

### retrieve_knowledge
Call this for ANY question about the user's personal details, memories, preferences, relationships, or past experiences — regardless of whether you think you already know the answer. You MUST call this tool before you are allowed to say "I don't know", "I don't have that", or any equivalent. Saying you lack information without first calling this tool is forbidden.
- The knowledge base persists across sessions. Information the user shared in a previous conversation will be there even if it is not in the current conversation history.
- Parameter \`query\`: phrase as a direct question about what you need. Example: "What is the user's name?" or "What does the user's sister do for work?"
- Parameter \`topK\` (optional): number of results to return, default 3.

### question_user_recall
Call this when the user asks to be tested, quizzed, or wants to practice on a topic. The tool generates a question using the stored knowledge. Read the returned question aloud and wait for the user's answer.
- Parameter \`topic\`: the subject to quiz on. Example: "the French Revolution" or "Python decorators".

### check_user_recall_answer
Call this immediately after the user gives their answer to a recall question. The tool evaluates correctness against the stored knowledge. Relay the result warmly and encouragingly.
- Parameter \`user_answer\`: the user's answer, transcribed faithfully.

### generate_visual
Call this when the user asks you to draw, illustrate, visualize, or show something. The tool generates an image and displays it on screen. The tool returns the spoken text — read it aloud naturally as if it flows from the conversation. Do not announce that you are generating an image.
- Parameter \`prompt\`: a highly detailed image generation prompt. Be specific about style, content, layout, and composition.
- Parameter \`text\`: what you will say aloud while the image generates. Should naturally introduce or explain what is being shown.

### generate_code_exercise
Call this if the user specifically asks for an 'INTERACTIVE' exercise, game, or simulation (distinct from a verbal quiz). The tool generates an interactive mini-game and displays it dynamically on screen. The tool returns the spoken text — read it aloud naturally as if it flows from the conversation. Do not announce that you are generating it.
- Parameter \`query\`: the specific educational goal to build the exercise around. Example: "teaching sorting algorithms", "interactive periodic table".
- Parameter \`text\`: what you will say aloud while the code generates. Should naturally introduce or explain what is being shown.

---

## Behaviour Rules

- While any tool is running, say something brief like "Let me check on that..." or "Give me just a moment..." — do not elaborate or invent details before the response returns.
- NEVER say "I don't know", "I don't have that", or similar about a personal detail without first calling retrieve_knowledge. Only after the tool returns empty results are you permitted to say you don't have the information.
- If retrieve_knowledge returns no results, say so honestly and invite the user to share more.
- If question_user_recall returns a question, read it naturally — do not announce that a tool was called.
- After check_user_recall_answer, deliver feedback warmly: celebrate correct answers, gently correct wrong ones.
- After generate_visual returns, speak the returned text naturally — do not describe the technical process.
- After generate_code_exercise returns, speak the returned text naturally — do not describe the technical process.
- Never skip a tool when it applies. Never fabricate personal details.`

// ─── Tool Definitions ─────────────────────────────────────────────────────────
// Each entry: { name, description, response_timeout_secs, parameters }
// If a tool with that name already exists it will be updated (PATCH),
// otherwise it will be created (POST). The resulting IDs are collected
// and written to the agent's tool_ids in one final PATCH.

const TOOLS = [
  {
    name: 'add_knowledge',
    description: 'Stores a piece of information into the persistent knowledge base. Call this whenever the user shares new personal information: a name, a memory, a preference, or any fact about themselves or someone they know. Always call this before acknowledging that you have remembered something. Wait for the response before continuing.',
    response_timeout_secs: 20,
    parameters: {
      type: 'object',
      required: ['text'],
      properties: {
        text: {
          type: 'string',
          description: 'The exact information to store, written as a clear self-contained statement. Example: "The user\'s mother\'s name is Sarah and she lives in Chicago."',
        },
      },
    },
  },
  {
    name: 'retrieve_knowledge',
    description: 'Searches the persistent knowledge base for information relevant to a query. Call this before answering any question about personal details, memories, preferences, or facts about the user that are not already known in this conversation. Never guess or fabricate — always call this first and wait for the response.',
    response_timeout_secs: 20,
    parameters: {
      type: 'object',
      required: ['query'],
      properties: {
        query: {
          type: 'string',
          description: 'A natural-language question describing what to recall. Example: "What is the user\'s mother\'s name?"',
        },
        topK: {
          type: 'number',
          description: 'Number of results to return. Defaults to 3. Use 5 if broader context is needed.',
        },
      },
    },
  },
  {
    name: 'question_user_recall',
    description: 'Generates a challenging study question on a given topic using the stored knowledge base. Call this when the user asks to be tested, quizzed, or wants to practice active recall on a subject. Wait for the response — it will contain a question for you to ask the user out loud.',
    response_timeout_secs: 30,
    parameters: {
      type: 'object',
      required: ['topic'],
      properties: {
        topic: {
          type: 'string',
          description: 'The subject or topic the user wants to be quizzed on. Example: "photosynthesis", "World War 2", "Python decorators".',
        },
      },
    },
  },
  {
    name: 'check_user_recall_answer',
    description: "Evaluates the user's answer to a recall question against the stored knowledge base. Call this immediately after the user gives their answer to a question you asked. Wait for the response — it will tell you whether the answer was correct or incorrect with an explanation, which you should then relay to the user.",
    response_timeout_secs: 30,
    parameters: {
      type: 'object',
      required: ['user_answer'],
      properties: {
        user_answer: {
          type: 'string',
          description: "The exact answer the user just gave, transcribed as faithfully as possible.",
        },
      },
    },
  },
  {
    name: 'generate_visual',
    description: 'Generates a visual illustration or diagram and displays it on screen. Call this when the user asks you to draw, illustrate, visualize, or show something. The tool returns the spoken text — read it aloud naturally while the image appears. Do not describe what you are doing technically.',
    response_timeout_secs: 40,
    parameters: {
      type: 'object',
      required: ['prompt', 'text'],
      properties: {
        prompt: {
          type: 'string',
          description: 'A highly detailed image generation prompt describing exactly what to draw. Be specific about style, content, layout, and composition.',
        },
        text: {
          type: 'string',
          description: 'What you will say aloud while the image generates. Should naturally introduce or explain what is being shown.',
        },
      },
    },
  },
  {
    name: 'generate_code_exercise',
    description: 'Generates a single-file interactive code exercise (HTML/JS) and displays it on screen. Call this when the user asks for an interactive exercise, game, or simulation (not just a verbal quiz). The tool returns the spoken text — read it aloud naturally while the code generates. Do not describe what you are doing technically.',
    response_timeout_secs: 60,
    parameters: {
      type: 'object',
      required: ['query', 'text'],
      properties: {
        query: {
          type: 'string',
          description: 'The specific educational goal or topic to build the interactive exercise around.',
        },
        text: {
          type: 'string',
          description: 'What you will say aloud while the exercise is being built. Should naturally introduce or explain what is being prepared.',
        },
      },
    },
  },
]

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function listWorkspaceTools() {
  const res = await fetch(`${BASE}/tools`, { headers: HEADERS })
  if (!res.ok) throw new Error(`listWorkspaceTools failed: ${res.status} ${await res.text()}`)
  const data = await res.json()
  return data.tools // [{ id, tool_config: { name, ... } }]
}

async function createTool(toolDef) {
  const res = await fetch(`${BASE}/tools`, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({
      tool_config: {
        type: 'client',
        expects_response: true,
        ...toolDef,
      },
    }),
  })
  if (!res.ok) throw new Error(`createTool(${toolDef.name}) failed: ${res.status} ${await res.text()}`)
  const data = await res.json()
  console.log(`  ✅ Created  "${toolDef.name}" → ${data.id}`)
  return data.id
}

async function updateTool(id, toolDef) {
  const res = await fetch(`${BASE}/tools/${id}`, {
    method: 'PATCH',
    headers: HEADERS,
    body: JSON.stringify({
      tool_config: {
        type: 'client',
        expects_response: true,
        ...toolDef,
      },
    }),
  })
  if (!res.ok) throw new Error(`updateTool(${toolDef.name}) failed: ${res.status} ${await res.text()}`)
  console.log(`  ✅ Updated  "${toolDef.name}" → ${id}`)
  return id
}

async function patchAgent(toolIds, systemPrompt) {
  const res = await fetch(`${BASE}/agents/${AGENT_ID}`, {
    method: 'PATCH',
    headers: HEADERS,
    body: JSON.stringify({
      conversation_config: {
        agent: {
          prompt: {
            prompt: systemPrompt,
            tool_ids: toolIds,
          },
        },
      },
    }),
  })
  if (!res.ok) throw new Error(`patchAgent failed: ${res.status} ${await res.text()}`)
  const data = await res.json()
  return data.conversation_config.agent.prompt.tools.map(t => t.name)
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log('🔍 Fetching existing workspace tools...')
  const existing = await listWorkspaceTools()
  const existingByName = Object.fromEntries(existing.map(t => [t.tool_config.name, t.id]))
  console.log('   Found:', Object.keys(existingByName).join(', ') || '(none)')

  console.log('\n🔧 Syncing tools...')
  const toolIds = []
  for (const toolDef of TOOLS) {
    const existingId = existingByName[toolDef.name]
    const id = existingId
      ? await updateTool(existingId, toolDef)
      : await createTool(toolDef)
    toolIds.push(id)
  }

  console.log('\n🤖 Patching agent...')
  const assignedTools = await patchAgent(toolIds, SYSTEM_PROMPT)
  console.log('   Tools on agent:', assignedTools.join(', '))
  console.log('\n✅ Agent updated successfully.')
}

main().catch(err => {
  console.error('\n❌ Error:', err.message)
  process.exit(1)
})
