import { useRef, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'

/* ----- Tuning constants ----- */
const DISTORTION_FACTOR  = 0.19
const JITTER_AMPLITUDE   = 0.0004
const TARGET_SMOOTHING   = 0.15
const PARTICLE_SIZE      = 0.006
const PARTICLE_OPACITY   = 0.75
const MAX_SWAY_RAD       = 0.087
const SPHERE_RADIUS      = 0.25
// thinking.glb is normalised to match the avatar head's own Y-span (computed in useMemo)

export default function GhostHead({ pulseRef, isInteractingRef, isThinkingRef, resultMorphRef, isGeneratingRef }) {
  const { scene }               = useGLTF('/avatar.glb')
  const { scene: thinkingScene } = useGLTF('/thinking.glb')
  const { scene: successScene }  = useGLTF('/success.glb')
  const { scene: failureScene }  = useGLTF('/failure.glb')
  const { scene: gearScene }     = useGLTF('/gear.glb')

  const pointsRef = useRef(null)
  const groupRef  = useRef(null)

  const smoothPulseRef  = useRef(0)
  const smoothResultRef = useRef(0) // -1.0 to 1.0 (failure to success)
  const generateMorphRef = useRef(0) // 0 to 1
  const generateColorLerpRef = useRef(0) // 0 to 1 for bouncing pastel colors
  const timeRef         = useRef(0)

  const { homePositions, spherePositions, thinkingPositions, successPositions, failurePositions, gearPositions, normals, particleCount, headCenterY } = useMemo(() => {
    /* ------------------------------------------------------------------ */
    /*  1. Avatar — extract vertex positions + normals + face samples      */
    /* ------------------------------------------------------------------ */
    scene.updateMatrixWorld(true)

    const posArr  = []
    const normArr = []
    const SAMPLES_PER_FACE = 3

    scene.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return

      const geo        = node.geometry
      const posAttr    = geo.attributes.position
      const normAttr   = geo.attributes.normal
      const index      = geo.index
      const worldMatrix  = node.matrixWorld
      const normalMatrix = new THREE.Matrix3().getNormalMatrix(worldMatrix)

      const pushVertex = (pos, norm) => {
        posArr.push(pos.x, pos.y, pos.z)
        normArr.push(norm.x, norm.y, norm.z)
      }

      const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3()
      const nA = new THREE.Vector3(), nB = new THREE.Vector3(), nC = new THREE.Vector3()

      for (let i = 0; i < posAttr.count; i++) {
        const v = new THREE.Vector3().fromBufferAttribute(posAttr, i).applyMatrix4(worldMatrix)
        const n = normAttr
          ? new THREE.Vector3().fromBufferAttribute(normAttr, i).applyMatrix3(normalMatrix).normalize()
          : new THREE.Vector3(0, 1, 0)
        pushVertex(v, n)
      }

      const faceCount = index ? index.count / 3 : posAttr.count / 3
      for (let f = 0; f < faceCount; f++) {
        const iA = index ? index.getX(f * 3)     : f * 3
        const iB = index ? index.getX(f * 3 + 1) : f * 3 + 1
        const iC = index ? index.getX(f * 3 + 2) : f * 3 + 2

        vA.fromBufferAttribute(posAttr, iA).applyMatrix4(worldMatrix)
        vB.fromBufferAttribute(posAttr, iB).applyMatrix4(worldMatrix)
        vC.fromBufferAttribute(posAttr, iC).applyMatrix4(worldMatrix)

        if (normAttr) {
          nA.fromBufferAttribute(normAttr, iA).applyMatrix3(normalMatrix).normalize()
          nB.fromBufferAttribute(normAttr, iB).applyMatrix3(normalMatrix).normalize()
          nC.fromBufferAttribute(normAttr, iC).applyMatrix3(normalMatrix).normalize()
        } else {
          nA.set(0, 1, 0); nB.set(0, 1, 0); nC.set(0, 1, 0)
        }

        for (let s = 0; s < SAMPLES_PER_FACE; s++) {
          let r1 = Math.random(), r2 = Math.random()
          if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2 }
          const r3 = 1 - r1 - r2
          const pos = new THREE.Vector3(
            vA.x * r1 + vB.x * r2 + vC.x * r3,
            vA.y * r1 + vB.y * r2 + vC.y * r3,
            vA.z * r1 + vB.z * r2 + vC.z * r3
          )
          const norm = new THREE.Vector3(
            nA.x * r1 + nB.x * r2 + nC.x * r3,
            nA.y * r1 + nB.y * r2 + nC.y * r3,
            nA.z * r1 + nB.z * r2 + nC.z * r3
          ).normalize()
          pushVertex(pos, norm)
        }
      }
    })

    let minY = Infinity, maxY = -Infinity
    for (let i = 1; i < posArr.length; i += 3) {
      if (posArr[i] < minY) minY = posArr[i]
      if (posArr[i] > maxY) maxY = posArr[i]
    }
    const centerY = (minY + maxY) / 2
    const count   = posArr.length / 3

    /* ---- Sphere (speaking) positions ---- */
    const targetSphereArr = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      const u = Math.random(), v = Math.random()
      const theta = u * 2.0 * Math.PI
      const phi   = Math.acos(2.0 * v - 1.0)
      targetSphereArr[i * 3]     = SPHERE_RADIUS * Math.sin(phi) * Math.cos(theta)
      targetSphereArr[i * 3 + 1] = SPHERE_RADIUS * Math.sin(phi) * Math.sin(theta) + centerY
      targetSphereArr[i * 3 + 2] = SPHERE_RADIUS * Math.cos(phi)
    }

    /* ------------------------------------------------------------------ */
    /*  2. thinking.glb — sample its surface to match particleCount        */
    /* ------------------------------------------------------------------ */
    thinkingScene.updateMatrixWorld(true)

    // Collect all triangle faces from thinking.glb
    const tFaces = [] // groups of 9 floats [ax,ay,az, bx,by,bz, cx,cy,cz]
    let tMinX = Infinity, tMaxX = -Infinity
    let tMinY = Infinity, tMaxY = -Infinity
    let tMinZ = Infinity, tMaxZ = -Infinity

    const pushFace = (ax, ay, az, bx, by, bz, cx, cy, cz) => {
      tFaces.push(ax, ay, az, bx, by, bz, cx, cy, cz)
      for (const x of [ax, bx, cx]) { if (x < tMinX) tMinX = x; if (x > tMaxX) tMaxX = x }
      for (const y of [ay, by, cy]) { if (y < tMinY) tMinY = y; if (y > tMaxY) tMaxY = y }
      for (const z of [az, bz, cz]) { if (z < tMinZ) tMinZ = z; if (z > tMaxZ) tMaxZ = z }
    }

    thinkingScene.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return
      const geo      = node.geometry
      const posAttr  = geo.attributes.position
      const idx      = geo.index
      const wm       = node.matrixWorld
      const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3()
      const fc = idx ? idx.count / 3 : posAttr.count / 3

      for (let f = 0; f < fc; f++) {
        const iA = idx ? idx.getX(f * 3)     : f * 3
        const iB = idx ? idx.getX(f * 3 + 1) : f * 3 + 1
        const iC = idx ? idx.getX(f * 3 + 2) : f * 3 + 2
        vA.fromBufferAttribute(posAttr, iA).applyMatrix4(wm)
        vB.fromBufferAttribute(posAttr, iB).applyMatrix4(wm)
        vC.fromBufferAttribute(posAttr, iC).applyMatrix4(wm)
        pushFace(vA.x, vA.y, vA.z, vB.x, vB.y, vB.z, vC.x, vC.y, vC.z)
      }
    })

    // Normalise thinking.glb to the same visual height as the avatar head
    const avatarHeight = maxY - minY
    const tCX = (tMinX + tMaxX) / 2
    const tCY = (tMinY + tMaxY) / 2
    const tCZ = (tMinZ + tMaxZ) / 2
    const tMaxDim = Math.max(tMaxX - tMinX, tMaxY - tMinY, tMaxZ - tMinZ)
    const tScale  = tMaxDim > 0 ? avatarHeight / tMaxDim : 1

    const tFaceCount   = tFaces.length / 9
    const thinkingPos  = new Float32Array(count * 3)

    if (tFaceCount > 0) {
      for (let i = 0; i < count; i++) {
        // Pick a random face, then a random barycentric point on it
        const f  = Math.floor(Math.random() * tFaceCount)
        const fi = f * 9
        let r1 = Math.random(), r2 = Math.random()
        if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2 }
        const r3 = 1 - r1 - r2
        thinkingPos[i * 3]     = ((tFaces[fi]     * r1 + tFaces[fi + 3] * r2 + tFaces[fi + 6] * r3) - tCX) * tScale
        thinkingPos[i * 3 + 1] = ((tFaces[fi + 1] * r1 + tFaces[fi + 4] * r2 + tFaces[fi + 7] * r3) - tCY) * tScale + centerY
        thinkingPos[i * 3 + 2] = ((tFaces[fi + 2] * r1 + tFaces[fi + 5] * r2 + tFaces[fi + 8] * r3) - tCZ) * tScale
      }
    } else {
      // Fallback: compact sphere if thinking.glb has no geometry
      for (let i = 0; i < count; i++) {
        const u = Math.random(), v = Math.random()
        const theta = u * 2 * Math.PI
        const phi   = Math.acos(2 * v - 1)
        const r     = SPHERE_RADIUS * 0.5
        thinkingPos[i * 3]     = r * Math.sin(phi) * Math.cos(theta)
        thinkingPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) + centerY
        thinkingPos[i * 3 + 2] = r * Math.cos(phi)
      }
    }

    /* ------------------------------------------------------------------ */
    /*  3. Helper: Sample a generic GLB scene to a Float32Array            */
    /* ------------------------------------------------------------------ */
    const sampleSceneToPositions = (sScene) => {
      sScene.updateMatrixWorld(true)
      const faces = [] // 9 floats per triangle
      let minX = Infinity, maxX = -Infinity
      let minY = Infinity, maxY = -Infinity
      let minZ = Infinity, maxZ = -Infinity

      sScene.traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return
        const geoAttr = node.geometry.attributes.position
        const idx     = node.geometry.index
        const wm      = node.matrixWorld
        const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3()
        const fc = idx ? idx.count / 3 : geoAttr.count / 3

        for (let f = 0; f < fc; f++) {
          const iA = idx ? idx.getX(f * 3)     : f * 3
          const iB = idx ? idx.getX(f * 3 + 1) : f * 3 + 1
          const iC = idx ? idx.getX(f * 3 + 2) : f * 3 + 2
          vA.fromBufferAttribute(geoAttr, iA).applyMatrix4(wm)
          vB.fromBufferAttribute(geoAttr, iB).applyMatrix4(wm)
          vC.fromBufferAttribute(geoAttr, iC).applyMatrix4(wm)
          faces.push(vA.x, vA.y, vA.z, vB.x, vB.y, vB.z, vC.x, vC.y, vC.z)
          for (const x of [vA.x, vB.x, vC.x]) { if (x < minX) minX = x; if (x > maxX) maxX = x }
          for (const y of [vA.y, vB.y, vC.y]) { if (y < minY) minY = y; if (y > maxY) maxY = y }
          for (const z of [vA.z, vB.z, vC.z]) { if (z < minZ) minZ = z; if (z > maxZ) maxZ = z }
        }
      })

      // avatarHeight is captured from the outer useMemo scope (avatar Y-span) — do NOT re-declare here
      const cX = (minX + maxX) / 2
      const cY = (minY + maxY) / 2
      const cZ = (minZ + maxZ) / 2
      const maxDim = Math.max(maxX - minX, maxY - minY, maxZ - minZ)
      const scale  = maxDim > 0 ? avatarHeight / maxDim : 1

      const fCount = faces.length / 9
      const posArr = new Float32Array(count * 3)

      if (fCount > 0) {
        for (let i = 0; i < count; i++) {
          const f  = Math.floor(Math.random() * fCount)
          const fi = f * 9
          let r1 = Math.random(), r2 = Math.random()
          if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2 }
          const r3 = 1 - r1 - r2
          posArr[i * 3]     = ((faces[fi]     * r1 + faces[fi + 3] * r2 + faces[fi + 6] * r3) - cX) * scale
          posArr[i * 3 + 1] = ((faces[fi + 1] * r1 + faces[fi + 4] * r2 + faces[fi + 7] * r3) - cY) * scale + centerY
          posArr[i * 3 + 2] = ((faces[fi + 2] * r1 + faces[fi + 5] * r2 + faces[fi + 8] * r3) - cZ) * scale
        }
      } else {
        // Fallback compact sphere
        for (let i = 0; i < count; i++) {
          const u = Math.random(), v = Math.random()
          const th = u * 2 * Math.PI
          const ph = Math.acos(2 * v - 1)
          const r  = SPHERE_RADIUS * 0.5
          posArr[i * 3]     = r * Math.sin(ph) * Math.cos(th)
          posArr[i * 3 + 1] = r * Math.sin(ph) * Math.sin(th) + centerY
          posArr[i * 3 + 2] = r * Math.cos(ph)
        }
      }
      return posArr
    }

    const sArr = sampleSceneToPositions(successScene)
    const fArr = sampleSceneToPositions(failureScene)
    const gArr = sampleSceneToPositions(gearScene)

    return {
      homePositions:     new Float32Array(posArr),
      spherePositions:   targetSphereArr,
      thinkingPositions: thinkingPos,
      successPositions:  sArr,
      failurePositions:  fArr,
      gearPositions:     gArr,
      normals:           new Float32Array(normArr),
      particleCount:     count,
      headCenterY:       centerY,
    }
  }, [scene, thinkingScene, successScene, failureScene, gearScene])

  /* Mutable BufferGeometry — positions written every frame */
  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(homePositions.slice(), 3))
    return geo
  }, [homePositions])

  const morphRef      = useRef(0) // 0 = Head, 1 = Sphere
  const thinkMorphRef = useRef(0) // 0 = normal,  1 = thinking.glb shape

  /* ---- Animation loop ---- */
  useFrame((state, delta) => {
    if (!pointsRef.current || !groupRef.current) return

    const posAttr   = pointsRef.current.geometry.attributes.position
    const positions = posAttr.array

    /* Smooth audio pulse */
    const targetPulse = typeof pulseRef.current === 'number' ? pulseRef.current : 0
    smoothPulseRef.current += (targetPulse - smoothPulseRef.current) * TARGET_SMOOTHING
    const pulse = smoothPulseRef.current

    /* Thinking morph */
    const isThinking = isThinkingRef?.current === true
    const targetThink = isThinking ? 1.0 : 0.0
    thinkMorphRef.current += (targetThink - thinkMorphRef.current) * (TARGET_SMOOTHING * 0.55)
    
    /* Generating (Gear) morph */
    const isGenerating = isGeneratingRef?.current === true
    const targetGenerate = isGenerating ? 1.0 : 0.0
    generateMorphRef.current += (targetGenerate - generateMorphRef.current) * TARGET_SMOOTHING
    const generateMorph = generateMorphRef.current
    
    // Suppress regular thinking and result morphs if we are generating
    
    /* Result (Success / Failure) morphing */
    const targetResult = typeof resultMorphRef?.current === 'number' ? resultMorphRef.current : 0
    smoothResultRef.current += (targetResult - smoothResultRef.current) * TARGET_SMOOTHING
    const resultVal = smoothResultRef.current
    const isSuccess = resultVal > 0     // 0 to 1
    const isFailure = resultVal < 0     // 0 to -1
    const activeResultMorph = Math.abs(resultVal) * (1.0 - generateMorph)
    
    const thinkMorph = thinkMorphRef.current * (1.0 - activeResultMorph) * (1.0 - generateMorph)

    /* Speaking morph (head → sphere), suppressed while thinking or showing result or generating */
    const isSpeaking  = pulse > 0.05 && !isThinking && targetResult === 0 && !isGenerating
    const targetMorph = isSpeaking ? 1.0 : 0.0
    morphRef.current += (targetMorph - morphRef.current) * (TARGET_SMOOTHING * 0.4)
    const morph = morphRef.current

    /* Time */
    timeRef.current += delta * (1.0 + pulse * 8.0)
    const time = timeRef.current

    /* Scale: gentle breathe-pulse during thinking, and expand on failure */
    let targetScale
    if (generateMorph > 0.01) {
      targetScale = 1.0 + Math.sin(time * 2.0) * 0.05 * generateMorph
    } else if (activeResultMorph > 0.01) {
      if (isFailure) {
        targetScale = 1.0 + Math.sin(time * 3.5) * 0.08 * activeResultMorph
      } else {
        targetScale = 1.0 + Math.sin(time * 1.5) * 0.03 * activeResultMorph
      }
    } else if (thinkMorph > 0.01) {
      targetScale = 1.0 + Math.sin(time * 2.6) * 0.055 * thinkMorph
    } else {
      targetScale = 1.0 + pulse * 0.15
    }
    groupRef.current.scale.setScalar(targetScale)

    /* Color */
    if (generateMorph > 0.01) {
      // Soft pastel color cycle (light blue to soft violet)
      generateColorLerpRef.current = (Math.sin(time * 1.5) + 1.0) / 2.0 // 0 to 1 oscillating
      const cLerp = generateColorLerpRef.current
      
      const lightBlue = new THREE.Color('#87CEFA')
      const softViolet = new THREE.Color('#DDA0DD')
      const targetColor = lightBlue.lerp(softViolet, cLerp)
      
      pointsRef.current.material.color.setRGB(targetColor.r, targetColor.g, targetColor.b)
      pointsRef.current.material.size = PARTICLE_SIZE * (1 + generateMorph * 0.5)
    } else if (activeResultMorph > 0.01) {
      if (isSuccess) {
        // Success: Bright green/teal pulse
        const successBreathe = 0.65 + Math.sin(time * 4) * 0.35 * activeResultMorph
        pointsRef.current.material.color.setRGB(
          0.2 + (0.8 * (1 - activeResultMorph)),
          0.8 + (0.2 * successBreathe),
          0.4 + (0.6 * (1 - activeResultMorph))
        )
      } else {
        // Failure: Hot red/orange angry pulse
        const failBreathe = 0.5 + Math.sin(time * 6) * 0.5 * activeResultMorph
        pointsRef.current.material.color.setRGB(
          0.9 + (0.1 * failBreathe),
          0.2 + (0.8 * (1 - activeResultMorph)),
          0.2 + (0.8 * (1 - activeResultMorph))
        )
      }
      pointsRef.current.material.size = PARTICLE_SIZE * (1 + activeResultMorph * 0.8)
    } else if (thinkMorph > 0.01) {
      // Soft cool breathe — blue-white while thinking
      const breathe = 0.65 + Math.sin(time * 2.6) * 0.35 * thinkMorph
      pointsRef.current.material.color.setRGB(
        0.55 + (1 - thinkMorph) * 0.45,
        0.72 + (1 - thinkMorph) * 0.28,
        breathe
      )
      pointsRef.current.material.size = PARTICLE_SIZE * (1 + thinkMorph * 0.5)
    } else {
      const brightness = 1.0 + pulse * 1.5
      pointsRef.current.material.color.setRGB(brightness, brightness, brightness)
      pointsRef.current.material.size = PARTICLE_SIZE
    }

    /* Per-particle positions */
    for (let i = 0; i < particleCount; i++) {
      const i3 = i * 3

      const jScale = 1 - thinkMorph * 0.7
      const jx = Math.sin(time * 1.5 + i * 0.37) * JITTER_AMPLITUDE * jScale
      const jy = Math.cos(time * 1.3 + i * 0.53) * JITTER_AMPLITUDE * jScale
      const jz = Math.sin(time * 1.7 + i * 0.71) * JITTER_AMPLITUDE * jScale

      /* Head */
      const headDist = pulse * DISTORTION_FACTOR * 1.5
      const hX = homePositions[i3]     + normals[i3]     * headDist
      const hY = homePositions[i3 + 1] + normals[i3 + 1] * headDist
      const hZ = homePositions[i3 + 2] + normals[i3 + 2] * headDist

      /* Sphere */
      const dx  = spherePositions[i3]
      const dy  = spherePositions[i3 + 1] - headCenterY
      const dz  = spherePositions[i3 + 2]
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1
      const diffusion  = Math.sin(i * 99.3) * 0.15
      const flareNoise = Math.sin((dx + dy + dz) * 15.0 + time * 3.5) * Math.cos(i * 13.7)
      const sDist      = diffusion + flareNoise * pulse * 1.5 + pulse * 0.4
      const sX = spherePositions[i3]     + (dx / len) * sDist
      const sY = spherePositions[i3 + 1] + (dy / len) * sDist
      const sZ = spherePositions[i3 + 2] + (dz / len) * sDist

      /* Head ↔ Sphere */
      const hsX = THREE.MathUtils.lerp(hX, sX, morph)
      const hsY = THREE.MathUtils.lerp(hY, sY, morph)
      const hsZ = THREE.MathUtils.lerp(hZ, sZ, morph)

      /* thinking.glb target — position-based wave ripple so nearby
         particles move together, creating smooth surface undulation */
      const tX0 = thinkingPositions[i3]
      const tY0 = thinkingPositions[i3 + 1]
      const tZ0 = thinkingPositions[i3 + 2]

      // Phase derived from world position → spatially coherent waves
      const wavePhase = tX0 * 6.1 + tY0 * 4.7 + tZ0 * 7.9
      const breatheAmt = Math.sin(time * 2.0 + wavePhase) * 0.022 * thinkMorph

      const rdx  = tX0
      const rdy  = tY0 - headCenterY
      const rdz  = tZ0
      const rlen = Math.sqrt(rdx * rdx + rdy * rdy + rdz * rdz) || 1

      const tX = tX0 + (rdx / rlen) * breatheAmt
      const tY = tY0 + (rdy / rlen) * breatheAmt
      const tZ = tZ0 + (rdz / rlen) * breatheAmt

      /* Final blend: head/sphere → thinking shape */
      const baseThinkX = THREE.MathUtils.lerp(hsX, tX, thinkMorph)
      const baseThinkY = THREE.MathUtils.lerp(hsY, tY, thinkMorph)
      const baseThinkZ = THREE.MathUtils.lerp(hsZ, tZ, thinkMorph)

      /* Add Generating (Gear) Layer */
      const gearX0 = gearPositions[i3]
      const gearY0 = gearPositions[i3 + 1]
      const gearZ0 = gearPositions[i3 + 2]
      
      const baseThinkGearX = THREE.MathUtils.lerp(baseThinkX, gearX0, generateMorph)
      const baseThinkGearY = THREE.MathUtils.lerp(baseThinkY, gearY0, generateMorph)
      const baseThinkGearZ = THREE.MathUtils.lerp(baseThinkZ, gearZ0, generateMorph)

      /* Add Result Success/Failure Layer */
      let rX = baseThinkX, rY = baseThinkY, rZ = baseThinkZ
      if (activeResultMorph > 0.001) {
        if (isSuccess) {
          const succX0 = successPositions[i3]
          const succY0 = successPositions[i3 + 1]
          const succZ0 = successPositions[i3 + 2]
          // Same stardust wave-breathe as thinking.glb
          const sWavePhase = succX0 * 6.1 + succY0 * 4.7 + succZ0 * 7.9
          const sBreatheAmt = Math.sin(time * 2.0 + sWavePhase) * 0.022 * activeResultMorph
          const sdx  = succX0, sdy = succY0 - headCenterY, sdz = succZ0
          const slen = Math.sqrt(sdx * sdx + sdy * sdy + sdz * sdz) || 1
          const sX = succX0 + (sdx / slen) * sBreatheAmt
          const sY = succY0 + (sdy / slen) * sBreatheAmt
          const sZ = succZ0 + (sdz / slen) * sBreatheAmt
          rX = THREE.MathUtils.lerp(baseThinkGearX, sX, activeResultMorph)
          rY = THREE.MathUtils.lerp(baseThinkGearY, sY, activeResultMorph)
          rZ = THREE.MathUtils.lerp(baseThinkGearZ, sZ, activeResultMorph)
        } else {
          // Failure uses breathing similar to thinking
          const failX0 = failurePositions[i3]
          const failY0 = failurePositions[i3 + 1]
          const failZ0 = failurePositions[i3 + 2]
          const fWavePhase = failX0 * 4.1 + failY0 * 5.7 + failZ0 * 6.9
          const fBreatheAmt = Math.sin(time * 4.0 + fWavePhase) * 0.035 * activeResultMorph
          
          const fdx = failX0, fdy = failY0 - headCenterY, fdz = failZ0
          const flen = Math.sqrt(fdx * fdx + fdy * fdy + fdz * fdz) || 1
          
          const fX = failX0 + (fdx / flen) * fBreatheAmt
          const fY = failY0 + (fdy / flen) * fBreatheAmt
          const fZ = failZ0 + (fdz / flen) * fBreatheAmt

          rX = THREE.MathUtils.lerp(baseThinkGearX, fX, activeResultMorph)
          rY = THREE.MathUtils.lerp(baseThinkGearY, fY, activeResultMorph)
          rZ = THREE.MathUtils.lerp(baseThinkGearZ, fZ, activeResultMorph)
        }
      } else {
        rX = baseThinkGearX
        rY = baseThinkGearY
        rZ = baseThinkGearZ
      }

      positions[i3]     = rX + jx
      positions[i3 + 1] = rY + jy
      positions[i3 + 2] = rZ + jz
    }

    posAttr.needsUpdate = true

    /* Rotation — always lerp, never hard-set, to prevent snapping during
       any mode transition (thinking → idle, thinking → speaking, etc.)

       Contributions blended:
         • spin  : accumulated during thinking
         • gear spin : continuous 360 rotation on Z-axis (and Y-axis) while generating
         • sway  : gentle sine idle
       As morphs change form, the spin fades and sway pulls head back. */
    if (!isInteractingRef.current) {
      const t       = state.clock.getElapsedTime()
      const swayY   = Math.sin(t * 0.3) * MAX_SWAY_RAD
      const swayX   = Math.sin(t * 0.4) * (MAX_SWAY_RAD * 0.3)
      const lerpRate = 0.05   // ~95 % of the way in 1 s — smooth but not sluggish

      // Spin contribution (only meaningful when thinkMorph > 0)
      groupRef.current.rotation.y += delta * 0.22 * thinkMorph
      groupRef.current.rotation.x += delta * 0.07 * thinkMorph
      
      // Gear spin contribution (fast continuous rotation)
      groupRef.current.rotation.z -= delta * 3.5 * generateMorph
      groupRef.current.rotation.y += delta * 1.5 * generateMorph

      // Sway pull 
      const idleWeight = (1 - thinkMorph) * (1 - generateMorph)
      groupRef.current.rotation.y += (swayY - groupRef.current.rotation.y) * lerpRate * idleWeight
      groupRef.current.rotation.x += (swayX - groupRef.current.rotation.x) * lerpRate * idleWeight
      groupRef.current.rotation.z += (0 - groupRef.current.rotation.z) * lerpRate * idleWeight
    }
  })

  return (
    <group ref={groupRef} position={[0, -headCenterY, 0]}>
      <points ref={pointsRef} geometry={geometry}>
        <pointsMaterial
          size={PARTICLE_SIZE}
          transparent
          opacity={PARTICLE_OPACITY}
          color="#ffffff"
          sizeAttenuation
          depthWrite={false}
        />
      </points>
    </group>
  )
}

useGLTF.preload('/avatar.glb')
useGLTF.preload('/thinking.glb')
useGLTF.preload('/success.glb')
useGLTF.preload('/failure.glb')
useGLTF.preload('/gear.glb')
