import { useRef, Component, Suspense } from 'react'
import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import GhostHead from './GhostHead'

/* ------------------------------------------------------------------ */
/*  Error boundary                                                     */
/* ------------------------------------------------------------------ */
class SceneErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ display: 'flex', height: '100%', width: '100%', alignItems: 'center', justifyContent: 'center' }}>
          <button
            onClick={() => this.setState({ hasError: false })}
            style={{
              borderRadius: 12,
              border: '1px solid rgba(255,255,255,0.2)',
              background: 'rgba(255,255,255,0.05)',
              padding: '12px 24px',
              fontSize: 14,
              color: '#fff',
              cursor: 'pointer',
            }}
          >
            Scene crashed — click to retry
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

/* ------------------------------------------------------------------ */
/*  Inner scene (inside Canvas so R3F hooks work)                      */
/* ------------------------------------------------------------------ */
function SceneContent({ pulseRef, isThinkingRef, resultMorphRef, isGeneratingRef }) {
  const isInteractingRef = useRef(false)

  return (
    <>
      <Suspense fallback={null}>
        <GhostHead pulseRef={pulseRef} isInteractingRef={isInteractingRef} isThinkingRef={isThinkingRef} resultMorphRef={resultMorphRef} isGeneratingRef={isGeneratingRef} />
      </Suspense>

      <OrbitControls
        enablePan={false}
        minDistance={0.3}
        maxDistance={5}
        onStart={() => { isInteractingRef.current = true }}
        onEnd={() => { isInteractingRef.current = false }}
      />
    </>
  )
}

/* ------------------------------------------------------------------ */
/*  Scene — transparent canvas for the Vessel                         */
/* ------------------------------------------------------------------ */
export default function Scene({ pulseRef, isThinkingRef, resultMorphRef, isGeneratingRef }) {
  return (
    <SceneErrorBoundary>
      <Canvas
        camera={{ position: [0, 0, 3.5], fov: 40, near: 0.01 }}
        gl={{ antialias: true, alpha: true }}
        style={{
          width: '100%',
          height: '100%',
          background: 'transparent',
        }}
        onCreated={({ gl, camera }) => {
          /* CRITICAL: clear to fully transparent so the desktop shows through */
          gl.setClearColor(0x000000, 0)
          camera.lookAt(0, 0, 0)

          const canvas = gl.domElement
          canvas.addEventListener('webglcontextlost', (e) => e.preventDefault())
        }}
      >
        <SceneContent pulseRef={pulseRef} isThinkingRef={isThinkingRef} resultMorphRef={resultMorphRef} isGeneratingRef={isGeneratingRef} />
      </Canvas>
    </SceneErrorBoundary>
  )
}
