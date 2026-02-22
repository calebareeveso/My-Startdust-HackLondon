import { useReducer, useCallback, useState, useEffect } from 'react'
import StepVoiceCapture from './StepVoiceCapture'
import StepAvatarCapture from './StepAvatarCapture'

/**
 * Onboarding flow:
 *  voice  → Duplicate base agent + record 10s voice → clone voice → update agent voice
 *  avatar → Take/upload photo → fal-ai/meshy image-to-3D → replace avatar.glb
 *  done   → Overlay fades out
 *
 * Both steps have Skip buttons — the full pipeline is expected to fail in dev
 * but the logic is structured correctly for when APIs are configured.
 */

const initialState = {
  step: 'voice',       // voice | avatar | done
  agentId: null,       // ID of the newly duplicated ElevenLabs agent
  voiceId: null,       // ID of the cloned voice
  skippedVoice: false,
  skippedAvatar: false,
}

function reducer(state, action) {
  switch (action.type) {
    case 'VOICE_COMPLETE':
      return {
        ...state,
        agentId: action.payload.agentId,
        voiceId: action.payload.voiceId,
        step: 'avatar',
      }
    case 'VOICE_SKIP':
      return { ...state, skippedVoice: true, step: 'avatar' }
    case 'AVATAR_COMPLETE':
      return { ...state, step: 'done' }
    case 'AVATAR_SKIP':
      return { ...state, skippedAvatar: true, step: 'done' }
    default:
      return state
  }
}

export default function OnboardingOverlay({ onComplete }) {
  const [state, dispatch] = useReducer(reducer, initialState)
  const [stepOpacity, setStepOpacity] = useState(1)
  const [overlayOpacity, setOverlayOpacity] = useState(1)

  // Ensure the overlay is interactive (home.jsx enables click-through on mount)
  useEffect(() => {
    const disable = () => {
      if (typeof window !== 'undefined' && window.ipc) {
        window.ipc.send('set-ignore-mouse-events', false)
      }
    }
    disable()
    const interval = setInterval(disable, 200)
    const stop = setTimeout(() => clearInterval(interval), 2000)

    return () => {
      clearInterval(interval)
      clearTimeout(stop)
      if (typeof window !== 'undefined' && window.ipc) {
        window.ipc.send('set-ignore-mouse-events', true, { forward: true })
      }
    }
  }, [])

  // When step reaches 'done', fade the overlay out and call onComplete
  useEffect(() => {
    if (state.step !== 'done') return
    setOverlayOpacity(0)
    const t = setTimeout(() => onComplete(), 800)
    return () => clearTimeout(t)
  }, [state.step, onComplete])

  const transitionTo = useCallback((actionType, payload) => {
    setStepOpacity(0)
    setTimeout(() => {
      dispatch({ type: actionType, payload })
      setStepOpacity(1)
    }, 400)
  }, [])

  const handleVoiceComplete = useCallback(
    (agentId, voiceId) => transitionTo('VOICE_COMPLETE', { agentId, voiceId }),
    [transitionTo]
  )
  const handleVoiceSkip = useCallback(
    () => transitionTo('VOICE_SKIP'),
    [transitionTo]
  )
  const handleAvatarComplete = useCallback(
    () => transitionTo('AVATAR_COMPLETE'),
    [transitionTo]
  )
  const handleAvatarSkip = useCallback(
    () => transitionTo('AVATAR_SKIP'),
    [transitionTo]
  )

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(0, 0, 0, 0.85)',
        fontFamily: '-apple-system, system-ui, BlinkMacSystemFont, sans-serif',
        color: '#fff',
        opacity: overlayOpacity,
        transition: 'opacity 0.8s ease',
      }}
    >
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>

      <div
        style={{
          width: '100%',
          height: '100%',
          opacity: stepOpacity,
          transition: 'opacity 0.4s ease',
        }}
      >
        {state.step === 'voice' && (
          <StepVoiceCapture
            onComplete={handleVoiceComplete}
            onSkip={handleVoiceSkip}
          />
        )}

        {state.step === 'avatar' && (
          <StepAvatarCapture
            onComplete={handleAvatarComplete}
            onSkip={handleAvatarSkip}
          />
        )}
      </div>

      {/* Step indicator dots */}
      {(state.step === 'voice' || state.step === 'avatar') && (
        <div
          style={{
            position: 'absolute',
            bottom: 48,
            display: 'flex',
            gap: 8,
          }}
        >
          {['voice', 'avatar'].map((s) => (
            <div
              key={s}
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background:
                  state.step === s
                    ? 'rgba(255, 255, 255, 0.8)'
                    : 'rgba(255, 255, 255, 0.2)',
                transition: 'background 0.3s ease',
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}
