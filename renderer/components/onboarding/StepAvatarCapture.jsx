import { useState, useRef, useCallback, useEffect } from 'react'

/**
 * Step 2 — Avatar
 *
 * Pipeline (user can skip):
 *  1. User takes a webcam photo or uploads an image file
 *  2. POST image to fal-ai storage → public image URL
 *  3. Subscribe to fal-ai/meshy/v6/image-to-3d with that URL
 *  4. Poll until model_glb.url is available in the response
 *  5. IPC → 'download-and-replace-avatar' (main process downloads & writes avatar.glb)
 *  6. Call onComplete()
 *
 * Requires env vars (renderer/.env):
 *   NEXT_PUBLIC_FAL_KEY  — fal-ai API key (format: key_id:key_secret)
 *
 * NOTE: This pipeline is intentionally non-functional in dev
 * (fal-ai package not installed, no FAL_KEY set).
 * The Skip button is the expected path for now.
 */

const FAL_KEY = process.env.NEXT_PUBLIC_FAL_KEY

// ─── API helpers ─────────────────────────────────────────────────────────────

/**
 * Upload a blob to fal-ai storage and return a public URL.
 * fal-ai storage API: PUT https://fal.run/fal-ai/storage/upload
 */
async function uploadImageToFalStorage(blob, filename = 'face.png') {
  const res = await fetch('https://fal.run/fal-ai/storage/upload', {
    method: 'POST',
    headers: {
      Authorization: `Key ${FAL_KEY}`,
      'Content-Type': blob.type || 'image/png',
    },
    body: blob,
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(err.message || `fal storage upload failed (${res.status})`)
  }
  const data = await res.json()
  // Returns { url: "https://..." }
  if (!data.url) throw new Error('fal storage upload: missing url in response')
  return data.url
}

/**
 * Submit an image-to-3D job to fal-ai/meshy/v6/image-to-3d.
 * Uses the queue API: POST to enqueue, then poll GET until complete.
 *
 * Response shape when complete:
 * {
 *   model_glb: { url: "https://...", file_name: "model.glb", ... },
 *   thumbnail: { url: "https://...", ... }
 * }
 */
async function convertImageTo3D(imageUrl, onProgress) {
  // Enqueue the job
  const enqueueRes = await fetch('https://queue.fal.run/fal-ai/meshy/v6/image-to-3d', {
    method: 'POST',
    headers: {
      Authorization: `Key ${FAL_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ input: { image_url: imageUrl } }),
  })
  if (!enqueueRes.ok) {
    const err = await enqueueRes.json().catch(() => ({}))
    throw new Error(err.detail || `fal enqueue failed (${enqueueRes.status})`)
  }
  const { request_id } = await enqueueRes.json()
  if (!request_id) throw new Error('fal enqueue: missing request_id')

  onProgress('Generating 3D model...')
  console.log('[Onboarding] fal-ai request_id:', request_id)

  // Poll the status endpoint
  const statusUrl = `https://queue.fal.run/fal-ai/meshy/v6/image-to-3d/requests/${request_id}/status`
  const resultUrl = `https://queue.fal.run/fal-ai/meshy/v6/image-to-3d/requests/${request_id}`

  for (let attempt = 0; attempt < 60; attempt++) {
    await new Promise((r) => setTimeout(r, 3000)) // poll every 3s

    const statusRes = await fetch(statusUrl, {
      headers: { Authorization: `Key ${FAL_KEY}` },
    })
    if (!statusRes.ok) continue

    const status = await statusRes.json()
    const queueStatus = status.status || status.queue_position

    if (status.status === 'COMPLETED') {
      // Fetch the final result
      const resultRes = await fetch(resultUrl, {
        headers: { Authorization: `Key ${FAL_KEY}` },
      })
      const result = await resultRes.json()
      if (!result.model_glb?.url) throw new Error('3D conversion completed but no GLB URL in response')
      return result.model_glb.url
    }

    if (status.status === 'FAILED') {
      throw new Error('fal-ai 3D conversion failed')
    }

    const position = status.queue_position
    if (position != null) onProgress(`In queue (position ${position})...`)
    else onProgress('Generating 3D model...')
  }

  throw new Error('3D conversion timed out after 3 minutes')
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function StepAvatarCapture({ onComplete, onSkip }) {
  const [mode, setMode] = useState('choose') // choose | camera | preview | processing
  const [imageDataURL, setImageDataURL] = useState(null)
  const [imageBlob, setImageBlob] = useState(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState(null)
  const [portalOpen, setPortalOpen] = useState(false)

  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const streamRef = useRef(null)
  const fileInputRef = useRef(null)

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }, [])

  useEffect(() => stopCamera, [stopCamera])

  const openCamera = async () => {
    setError(null)
    setMode('camera')
    requestAnimationFrame(() => setTimeout(() => setPortalOpen(true), 50))

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 512, height: 512, facingMode: 'user' },
      })
      streamRef.current = stream
      if (videoRef.current) videoRef.current.srcObject = stream
    } catch (e) {
      setError('Could not access camera. Check system permissions.')
      setMode('choose')
      setPortalOpen(false)
    }
  }

  const capturePhoto = () => {
    if (!videoRef.current || !canvasRef.current) return
    const canvas = canvasRef.current
    canvas.width = 512
    canvas.height = 512
    const ctx = canvas.getContext('2d')
    const video = videoRef.current
    const size = Math.min(video.videoWidth, video.videoHeight)
    const sx = (video.videoWidth - size) / 2
    const sy = (video.videoHeight - size) / 2
    // Mirror the image
    ctx.translate(512, 0)
    ctx.scale(-1, 1)
    ctx.drawImage(video, sx, sy, size, size, 0, 0, 512, 512)
    ctx.setTransform(1, 0, 0, 1, 0, 0)

    canvas.toBlob((blob) => {
      setImageBlob(blob)
      setImageDataURL(canvas.toDataURL('image/png'))
      setMode('preview')
      stopCamera()
    }, 'image/png')
  }

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      const canvas = canvasRef.current || document.createElement('canvas')
      canvas.width = 512
      canvas.height = 512
      const ctx = canvas.getContext('2d')
      const size = Math.min(img.width, img.height)
      ctx.drawImage(img, (img.width - size) / 2, (img.height - size) / 2, size, size, 0, 0, 512, 512)
      canvas.toBlob((blob) => {
        setImageBlob(blob)
        setImageDataURL(canvas.toDataURL('image/png'))
        setMode('preview')
        URL.revokeObjectURL(url)
      }, 'image/png')
    }
    img.src = url
  }

  const retake = () => {
    setImageBlob(null)
    setImageDataURL(null)
    setPortalOpen(false)
    setMode('choose')
    setError(null)
  }

  const confirmAvatar = async () => {
    if (!imageBlob) return
    setMode('processing')
    setError(null)

    try {
      // Step 1: Upload image to fal-ai storage for a public URL
      setStatus('Uploading image...')
      const imageUrl = await uploadImageToFalStorage(imageBlob, 'face.png')
      console.log('[Onboarding] Image uploaded to fal storage:', imageUrl)

      // Step 2: Convert to 3D model via fal-ai/meshy/v6/image-to-3d
      const glbUrl = await convertImageTo3D(imageUrl, setStatus)
      console.log('[Onboarding] 3D GLB URL:', glbUrl)

      // Step 3: Main process downloads the GLB and replaces renderer/public/avatar.glb
      setStatus('Replacing avatar...')
      if (window.ipc) {
        await window.ipc.invoke('download-and-replace-avatar', glbUrl)
      }
      console.log('[Onboarding] avatar.glb replaced')

      onComplete()
    } catch (e) {
      console.error('[Onboarding] Avatar pipeline error:', e)
      setError(e.message)
      setMode('preview')
      setStatus('')
    }
  }

  return (
    <div style={centerColumn}>
      {/* Title */}
      <div style={{ textAlign: 'center' }}>
        <h2 style={titleStyle}>Your 3D Avatar</h2>
        <p style={subtitleStyle}>
          {mode === 'choose' && 'Take or upload a photo — your face becomes a 3D particle cloud'}
          {mode === 'camera' && 'Position your face in the portal'}
          {mode === 'preview' && 'This image will be converted to a 3D model'}
          {mode === 'processing' && status}
        </p>
      </div>

      {/* Visual */}
      <div style={glassPanel}>
        {mode === 'choose' && (
          <div
            style={{
              width: 120,
              height: 120,
              borderRadius: '50%',
              border: '2px solid rgba(255,255,255,0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 0 30px rgba(255,255,255,0.05)',
            }}
          >
            <span style={{ fontSize: 40, opacity: 0.4 }}>&#9737;</span>
          </div>
        )}

        {mode === 'camera' && (
          <div
            style={{
              width: 280,
              height: 280,
              borderRadius: '50%',
              overflow: 'hidden',
              clipPath: portalOpen ? 'circle(50% at 50% 50%)' : 'circle(0% at 50% 50%)',
              transition: 'clip-path 0.8s cubic-bezier(0.25, 0.8, 0.25, 1)',
              border: '2px solid rgba(255,255,255,0.2)',
              boxShadow: '0 0 40px rgba(255,255,255,0.15)',
            }}
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }}
            />
          </div>
        )}

        {mode === 'preview' && imageDataURL && (
          <div
            style={{
              width: 280,
              height: 280,
              borderRadius: '50%',
              overflow: 'hidden',
              border: '2px solid rgba(255,255,255,0.2)',
              boxShadow: '0 0 40px rgba(255,255,255,0.15)',
            }}
          >
            <img src={imageDataURL} alt="Captured face" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          </div>
        )}

        {mode === 'processing' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={spinnerStyle} />
            <span style={{ fontSize: 14, color: 'rgba(255,255,255,0.5)' }}>{status}</span>
          </div>
        )}
      </div>

      {/* Hidden */}
      <canvas ref={canvasRef} style={{ display: 'none' }} />
      <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileUpload} style={{ display: 'none' }} />

      {/* Actions */}
      <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
        {mode === 'choose' && (
          <>
            <button onClick={openCamera} style={primaryBtn}>Open Camera</button>
            <button onClick={() => fileInputRef.current?.click()} style={secondaryBtn}>Upload Photo</button>
          </>
        )}
        {mode === 'camera' && (
          <button onClick={capturePhoto} style={primaryBtn}>Capture</button>
        )}
        {mode === 'preview' && (
          <>
            <button onClick={retake} style={secondaryBtn}>Retake</button>
            <button onClick={confirmAvatar} style={primaryBtn}>Convert to 3D</button>
          </>
        )}
      </div>

      {error && (
        <p style={{ color: 'rgba(255,100,100,0.8)', fontSize: 13, maxWidth: 400, textAlign: 'center', margin: 0 }}>
          {error}
        </p>
      )}

      {mode !== 'processing' && (
        <button onClick={onSkip} style={skipBtn}>
          Skip — use default avatar
        </button>
      )}
    </div>
  )
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const centerColumn = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  height: '100%',
  gap: 32,
}

const titleStyle = {
  fontSize: 28,
  fontWeight: 300,
  color: 'rgba(255,255,255,0.9)',
  margin: 0,
  letterSpacing: 2,
}

const subtitleStyle = {
  fontSize: 14,
  color: 'rgba(255,255,255,0.4)',
  margin: '8px 0 0',
  letterSpacing: 0.5,
}

const glassPanel = {
  background: 'rgba(255,255,255,0.04)',
  border: '1px solid rgba(255,255,255,0.1)',
  borderRadius: 24,
  backdropFilter: 'blur(20px)',
  WebkitBackdropFilter: 'blur(20px)',
  padding: '40px 60px',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 24,
  minWidth: 380,
  minHeight: 380,
  justifyContent: 'center',
}

const primaryBtn = {
  background: 'linear-gradient(135deg, rgba(255,255,255,0.15), rgba(255,255,255,0.05))',
  border: '1px solid rgba(255,255,255,0.2)',
  borderRadius: 30,
  padding: '12px 32px',
  color: 'rgba(255,255,255,0.9)',
  fontSize: 14,
  cursor: 'pointer',
  letterSpacing: 1,
  backdropFilter: 'blur(10px)',
  WebkitBackdropFilter: 'blur(10px)',
}

const secondaryBtn = {
  background: 'rgba(255,255,255,0.05)',
  border: '1px solid rgba(255,255,255,0.1)',
  borderRadius: 30,
  padding: '12px 32px',
  color: 'rgba(255,255,255,0.5)',
  fontSize: 14,
  cursor: 'pointer',
  letterSpacing: 1,
}

const skipBtn = {
  background: 'none',
  border: 'none',
  color: 'rgba(255,255,255,0.3)',
  fontSize: 13,
  cursor: 'pointer',
  letterSpacing: 0.5,
  padding: '8px 16px',
}

const spinnerStyle = {
  width: 18,
  height: 18,
  border: '2px solid rgba(255,255,255,0.1)',
  borderTopColor: 'rgba(255,255,255,0.6)',
  borderRadius: '50%',
  animation: 'spin 0.8s linear infinite',
}
