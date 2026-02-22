import { GoogleGenAI } from '@google/genai'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

let __dirname
if (typeof __dirname === 'undefined') {
  // ESM equivalent if needed, though Webpack might polyfill it
  try {
    __dirname = path.dirname(fileURLToPath(import.meta.url))
  } catch (e) {
    __dirname = process.cwd()
  }
}

// Load renderer/.env into process.env if available (useful for dev in the main process)
const envPath = path.join(__dirname, '../../renderer/.env')
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, 'utf-8')
    .split('\n')
    .forEach(line => {
      const trimLine = line.trim()
      if (trimLine && !trimLine.startsWith('#')) {
        const parts = trimLine.split('=')
        if (parts.length > 1) {
          const key = parts[0].trim()
          let val = parts.slice(1).join('=').trim()
          if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1)
          else if (val.startsWith("'") && val.endsWith("'")) val = val.slice(1, -1)
          if (key && !process.env[key]) process.env[key] = val
        }
      }
    })
}

let ai = null
function getAI() {
  if (!ai) {
    if (!process.env.NEXT_PUBLIC_GEMINI_API_KEY) {
      console.warn('Warning: NEXT_PUBLIC_GEMINI_API_KEY missing in main process environment')
    }
    ai = new GoogleGenAI({ apiKey: process.env.NEXT_PUBLIC_GEMINI_API_KEY || '' })
  }
  return ai
}

export async function generateEmbedding(text) {
  const result = await getAI().models.embedContent({
    model: 'gemini-embedding-001',
    contents: text,
  })
  return result.embeddings[0].values
}

export function cosineSimilarity(a, b) {
  let dot = 0, normA = 0, normB = 0
  for (let i = 0; i < a.length; i++) {
    dot   += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB))
}

export async function generateText(prompt) {
  const result = await getAI().models.generateContent({
    model: 'gemini-2.5-flash',
    contents: prompt,
  })
  return result.text
}

export async function generateImage(prompt) {
  const hardcodedPrompt = prompt + "\n\nMinimalist whiteboard illustration style, clean black ink strokes on a pure white background, hand-drawn diagrammatic style. Aspect ratio 8:5. No shadows, high contrast."
  
  const result = await getAI().models.generateContent({
    model: 'gemini-2.5-flash-image',
    contents: hardcodedPrompt,
    config: {
      responseModalities: ['IMAGE'],
    }
  });

  const base64Image = result.candidates[0].content.parts.find(p => p.inlineData)?.inlineData.data;
  return `data:image/png;base64,${base64Image}`;  
}

export async function generateCodeExerciseStream(query, onChunk) {
  const prompt = `Act as an expert educational game developer. Create a single-file HTML/CSS/JS solution for an interactive exercise based on: ${query}.

Constraint 1: Everything MUST be in one self-contained HTML file (internal CSS/JS).
Constraint 2: No external CDNs or libraries (use raw JS/Canvas).
Constraint 3: Use a 'dark mode' aesthetic with glowing accents (cyber-education).
Constraint 4: The game must be responsive. CRITICAL: the exercise will initially load in a small floating window (approx 400x300 pixels). Ensure UI elements, text, and layouts fit this small size perfectly.`;

  const stream = await getAI().models.generateContentStream({
    model: 'gemini-2.5-flash',
    contents: prompt,
  });

  for await (const chunk of stream) {
    if (chunk.text) {
      // Strip markdown code block fences (e.g. ```html ... ```)
      let cleaned = chunk.text.replace(/```(html|javascript|css)?/gi, '').replace(/```/g, '');
      onChunk(cleaned);
    }
  }
}
