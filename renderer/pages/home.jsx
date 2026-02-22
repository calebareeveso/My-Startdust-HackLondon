import { useRef, useCallback, useEffect, useState } from 'react'
import Head from 'next/head'
import dynamic from 'next/dynamic'
import { IoIosResize } from 'react-icons/io'
import { useConversation } from '@elevenlabs/react'
import WhiteboardOverlay from '../components/WhiteboardOverlay'
import DigitalExerciseOverlay from '../components/DigitalExerciseOverlay'

/* Lazy-load the Three.js scene (SSR: off) */
const Scene = dynamic(() => import('../components/Scene'), { ssr: false })

export default function HomePage() {
  const pulseRef      = useRef(0)
  const isThinkingRef = useRef(false)
  const isGeneratingRef = useRef(false) // Trigger morph layer
  const resultMorphRef = useRef(0) // 1 = Success, -1 = Failure, 0 = Idle
  const chatHistoryRef = useRef([])
  
  const [showOverlay, setShowOverlay] = useState(false)
  const [generatedImageUrl, setGeneratedImageUrl] = useState(null)
  const [generatedImageText, setGeneratedImageText] = useState("")

  const [showExerciseOverlay, setShowExerciseOverlay] = useState(false)
  const [exerciseCode, setExerciseCode] = useState("")
  const [isGeneratingExercise, setIsGeneratingExercise] = useState(false)
  const [exerciseCaption, setExerciseCaption] = useState("")

  // Listen for Exercise Generation Stream from IPC
  useEffect(() => {
    if (typeof window === 'undefined' || !window.ipc) return;
    
    const offChunk = window.ipc.on('exercise-chunk', (chunk) => {
      setExerciseCode(prev => prev + chunk);
    });
    
    const offDone = window.ipc.on('exercise-done', () => {
      setIsGeneratingExercise(false);
      isGeneratingRef.current = false; // Turn off the gear morph
    });
    
    const offError = window.ipc.on('exercise-error', (err) => {
      console.error("Exercise generation error:", err);
      setIsGeneratingExercise(false);
      isGeneratingRef.current = false;
      setExerciseCode(prev => prev + `\n\n<!-- Error: ${err} -->`);
    });

    return () => {
      offChunk();
      offDone();
      offError();
    };
  }, []);

  // ElevenLabs SDK integration
  const conversation = useConversation({
    clientTools: {
      add_knowledge: async ({ text }) => {
        console.log('[add_knowledge] Storing:', text?.slice(0, 80))
        isThinkingRef.current = true
        try {
          const result = await window.ipc.invoke('add-knowledge', text)
          return result?.message || 'Knowledge stored.'
        } catch (err) {
          console.error('[add_knowledge] Error:', err)
          return 'Failed to store knowledge.'
        } finally {
          isThinkingRef.current = false
        }
      },

      retrieve_knowledge: async ({ query, topK }) => {
        console.log('[retrieve_knowledge] Query:', query)
        isThinkingRef.current = true
        try {
          const results = await window.ipc.invoke('retrieve-knowledge', query, topK || 3)
          if (!results || results.length === 0) return 'No relevant knowledge found.'
          return results.map((r, i) => `[${i + 1}] ${r.text}`).join('\n\n')
        } catch (err) {
          console.error('[retrieve_knowledge] Error:', err)
          return 'Failed to retrieve knowledge.'
        } finally {
          isThinkingRef.current = false
        }
      },

      question_user_recall: async ({ topic }) => {
        console.log('[question_user_recall] Topic:', topic)
        isThinkingRef.current = true
        try {
          // Step A: Search local knowledge
          const results = await window.ipc.invoke('retrieve-knowledge', topic, 3)
          const notesText = results && results.length > 0 
            ? results.map(r => r.text).join('\n') 
            : 'No local notes found on this topic.'

          // Step B: Call Gemini to generate a question
          const prompt = `This is what the student knows: ${notesText}\n\nGenerate ONE short-answer question about "${topic}" the question must be answerable using the limited knowledge provided, it could be excluding a some details in the question and asking for it. DO NOT provide the answer.`
          console.log('[question_user_recall] Sending to Gemini API...')
          const question = await window.ipc.invoke('gemini-generate', prompt)
          console.log('[question_user_recall] Gemini returned:', question)

          // Step C: Return question to ElevenLabs
          return question || "I couldn't generate a question at this time."
        } catch (err) {
          console.error('[question_user_recall] Error:', err)
          return 'Error generating a question.'
        } finally {
          isThinkingRef.current = false
        }
      },

      check_user_recall_answer: async ({ user_answer }) => {
        console.log('[check_user_recall_answer] Answer provided:', user_answer)
        isThinkingRef.current = true
        try {
          // Call Gemini to evaluate based on conversation history
          const historyText = chatHistoryRef.current.map(m => `${m.source === 'ai' ? 'Agent' : 'User'}: ${m.text}`).join('\n')
          const prompt = `Recent Conversation History:\n${historyText}\n\nUser's Answer to evaluate: ${user_answer}\n\nEvaluate the user's answer based on the context in the recent conversation history. If the user is fundamentally correct, respond EXACTLY starting with "Correct answer: " followed by a clear explanation. If incorrect, respond EXACTLY starting with "Incorrect answer: " followed by a clear explanation. Keep it concise for voice output.`
          console.log('[check_user_recall_answer] Sending to Gemini API...')
          const evaluation = await window.ipc.invoke('gemini-generate', prompt)
          console.log('[check_user_recall_answer] Gemini returned:', evaluation)

          // Step C: Visual Morphing Logic
          if (evaluation.toLowerCase().includes('incorrect answer:')) {
            console.log('[check_user_recall_answer] Morping to FAILURE state')
            resultMorphRef.current = -1
          } else if (evaluation.toLowerCase().includes('correct answer:')) {
            console.log('[check_user_recall_answer] Morping to SUCCESS state')
            resultMorphRef.current = 1
          }

          if (resultMorphRef.current !== 0) {
            setTimeout(() => {
              console.log('[check_user_recall_answer] Reverting morph state')
              resultMorphRef.current = 0
            }, 3000)
          }

          return evaluation || "I couldn't evaluate your answer."
        } catch (err) {
          console.error('[check_user_recall_answer] Error:', err)
          return 'Error evaluating the answer.'
        } finally {
          isThinkingRef.current = false
        }
      },

      generate_visual: async ({ prompt, text }) => {
        console.log('[generate_visual] Prompt:', prompt)
        console.log('[generate_visual] Text to read aloud:', text)
        
        isGeneratingRef.current = true
        setShowOverlay(true)
        setGeneratedImageUrl(null)
        setGeneratedImageText(text)
        
        try {
          const imageUrl = await window.ipc.invoke('generate-visual', prompt)
          console.log('[generate_visual] Got image URL', imageUrl.substring(0, 50) + "...")
          setGeneratedImageUrl(imageUrl)
          return text
        } catch (err) {
          console.error('[generate_visual] Error generating visual:', err)
          setShowOverlay(false)
          return "I'm sorry, I was unable to generate that illustration."
        } finally {
          isGeneratingRef.current = false
        }
      },

      generate_code_exercise: async ({ query, text }) => {
        console.log('[generate_code_exercise] Query:', query)
        console.log('[generate_code_exercise] Text to read aloud:', text)
        
        isGeneratingRef.current = true; // Trigger Gear morph
        setIsGeneratingExercise(true);
        setShowExerciseOverlay(true);
        setExerciseCode("");
        setExerciseCaption(text);
        
        window.ipc.send('generate-exercise', query);
        // Return immediately so the agent starts speaking while generating
        return text || "I am building your interactive exercise now.";
      },
    },
    onConnect: () => {
      console.log('✅ [ElevenLabs] Agent successfully connected!')
      console.log('🎤 [Microphone] Microphone stream active and sending data.')
    },
    onDisconnect: () => {
      console.log('❌ [ElevenLabs] Agent disconnected.')
      console.log('🔇 [Microphone] Microphone stream closed.')
      // Hard-reset morph state so the avatar never stays stuck in speaking/thinking form
      pulseRef.current = 0
      isThinkingRef.current = false
      chatHistoryRef.current = []
    },
    onMessage: (message) => {
      const source = message.source === 'ai' ? '🤖 Agent' : '🗣️ User'
      const text = message.message || message.text || JSON.stringify(message)
      console.log(`[Conversation] ${source} said: "${text}"`)
      chatHistoryRef.current.push({ source: message.source, text })
    },
    onError: (error) => {
      console.error('🚨 [ElevenLabs Error]:', error)
    },
  })

  useEffect(() => {
    let animationFrameId
    // Capture status at effect-creation time so the RAF loop can gate on it.
    // Including conversation.status in the dep array means React will cancel
    // this loop and start a fresh one the moment the session disconnects —
    // even if isSpeaking never flips to false on its own.
    const isConnected = conversation.status === 'connected'
    const updateVolume = () => {
      pulseRef.current = (isConnected && conversation.isSpeaking) ? 0.5 + Math.random() * 0.5 : 0
      animationFrameId = requestAnimationFrame(updateVolume)
    }
    updateVolume()
    return () => cancelAnimationFrame(animationFrameId)
  }, [conversation.isSpeaking, conversation.status])

  const toggleConversation = useCallback(async () => {
    if (conversation.status === 'connected') {
      await conversation.endSession()
    } else {
      try {
        await conversation.startSession({ agentId: "agent_1701khz2fkm6fpatfs601dpfn1w9" })
      } catch (err) {
        console.error('Failed to start ElevenLabs session', err)
      }
    }
  }, [conversation])

  // Click-through handling
  const handleMouseEnter = () => {
    if (typeof window !== 'undefined' && window.ipc) window.ipc.send('set-ignore-mouse-events', false)
  }
  const handleMouseLeave = () => {
    if (typeof window !== 'undefined' && window.ipc) window.ipc.send('set-ignore-mouse-events', true, { forward: true })
  }

  useEffect(() => {
    if (typeof window !== 'undefined' && window.ipc) window.ipc.send('set-ignore-mouse-events', true, { forward: true })
  }, [])

  const isThinking = conversation.status === 'connected' && isThinkingRef.current

  return (
    <>
      <Head>
        <title>Vessel</title>
        <meta name="description" content="Holographic stardust cloud Vessel" />
      </Head>

      <div style={{ position: 'relative', height: '100vh', width: '100vw', overflow: 'hidden', background: 'transparent' }}>

        {/* Window drag handle */}
        <div onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave}
          style={{ position: 'absolute', top: 24, left: 24, display: 'flex', gap: 12, zIndex: 50 }}>
          <div style={{
            width: 30, height: 30, borderRadius: '50%',
            background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)',
            backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'grab', WebkitAppRegion: 'drag',
          }} title="Drag to move">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.7)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="5 9 2 12 5 15"/><polyline points="9 5 12 2 15 5"/>
              <polyline points="19 9 22 12 19 15"/><polyline points="9 19 12 22 15 19"/>
              <line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/>
            </svg>
          </div>
        </div>

        {/* 3D particle scene */}
        <div style={{ position: 'absolute', inset: 0, background: 'transparent' }}
          onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave}>
          <Scene pulseRef={pulseRef} isThinkingRef={isThinkingRef} resultMorphRef={resultMorphRef} isGeneratingRef={isGeneratingRef} />
        </div>

        {/* Bottom controls */}
        <div style={{
          position: 'absolute', bottom: 0, left: 0, right: 0,
          display: 'flex', flexDirection: 'column', alignItems: 'center',
          gap: 16, padding: '0 16px 40px', pointerEvents: 'none',
        }}>
          <div onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave} style={{ pointerEvents: 'auto' }}>
            <button
              onClick={toggleConversation}
              className={`glossy-button ${conversation.status === 'connected' ? 'active' : ''}`}
              style={{
                width: 80, height: 80, borderRadius: '50%',
                border: '1px solid rgba(255,255,255,0.2)',
                background: conversation.status === 'connected'
                  ? 'linear-gradient(135deg, rgba(255,255,255,0.4), rgba(255,255,255,0.1))'
                  : 'linear-gradient(135deg, rgba(255,255,255,0.2), rgba(255,255,255,0.05))',
                backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)',
                boxShadow: conversation.status === 'connected'
                  ? 'inset 0 4px 15px rgba(255,255,255,0.6), 0 8px 32px rgba(255,255,255,0.4)'
                  : 'inset 0 4px 10px rgba(255,255,255,0.3), 0 8px 32px rgba(0,0,0,0.3)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer',
                transition: 'all 0.3s cubic-bezier(0.25, 0.8, 0.25, 1)',
                transform: conversation.status === 'connected' ? 'scale(0.95)' : 'scale(1)',
                outline: 'none',
              }}
            >
              <div style={{
                width: 30, height: 30, borderRadius: '50%',
                background: conversation.status === 'connected' ? '#fff' : 'rgba(255,255,255,0.5)',
                boxShadow: conversation.status === 'connected' ? '0 0 20px 5px rgba(255,255,255,0.8)' : 'none',
                transition: 'all 0.3s ease',
              }} />
            </button>
            <div style={{
              textAlign: 'center', marginTop: 12, color: 'rgba(255,255,255,0.7)', fontSize: 12,
              fontFamily: 'system-ui, sans-serif', textTransform: 'uppercase', letterSpacing: '0.1em',
            }}>
              {conversation.status === 'connected'
                ? (isThinking ? 'Thinking...' : conversation.isSpeaking ? 'Speaking' : 'Listening')
                : 'Start Session'}
            </div>
          </div>
        </div>

        {/* Resize handle */}
        <div
          onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            e.currentTarget.dataset.startX = e.clientX
            e.currentTarget.dataset.startY = e.clientY
            e.currentTarget.dataset.startW = window.innerWidth
            e.currentTarget.dataset.startH = window.innerHeight
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              const dx = e.clientX - parseFloat(e.currentTarget.dataset.startX)
              const dy = e.clientY - parseFloat(e.currentTarget.dataset.startY)
              if (typeof window.ipc !== 'undefined') {
                window.ipc.send('resize-window', {
                  width:  Math.max(400, parseFloat(e.currentTarget.dataset.startW) + dx),
                  height: Math.max(300, parseFloat(e.currentTarget.dataset.startH) + dy),
                })
              }
            }
          }}
          onPointerUp={(e) => e.currentTarget.releasePointerCapture(e.pointerId)}
          style={{
            position: 'absolute', bottom: 24, right: 24,
            width: 30, height: 30, borderRadius: '50%',
            background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)',
            backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'nwse-resize', WebkitAppRegion: 'no-drag', zIndex: 50, pointerEvents: 'auto',
          }}
          title="Drag to resize"
        >
          <IoIosResize size={15} color="rgba(255,255,255,0.7)" />
        </div>

        {/* Whiteboard Overlay */}
        {showOverlay && (
          <WhiteboardOverlay 
            imageUrl={generatedImageUrl} 
            captionText={generatedImageText}
            onClose={() => setShowOverlay(false)}
          />
        )}

        {/* Digital Exercise Overlay */}
        {showExerciseOverlay && (
          <DigitalExerciseOverlay 
            codeText={exerciseCode}
            isGenerating={isGeneratingExercise}
            captionText={exerciseCaption}
            onClose={() => setShowExerciseOverlay(false)}
          />
        )}
      </div>

      <style>{`
        .glossy-button:hover {
          transform: scale(1.05);
          box-shadow: inset 0 4px 15px rgba(255,255,255,0.5), 0 10px 40px rgba(255,255,255,0.2) !important;
        }
        .glossy-button.active:hover { transform: scale(0.95); }
      `}</style>
    </>
  )
}
