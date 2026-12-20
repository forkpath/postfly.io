import type { CardPalette } from './card-textures'
import type { SourceId, Vec3 } from './flow-math'

import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

import {
  ASSET_KINDS,
  ASSET_SIZE,
  DARK_PALETTE,
  drawAsset,
  drawPost,
  LIGHT_PALETTE,
  POST_KINDS,
  POST_SIZE
} from './card-textures'
import {
  approach,
  inboundPoint,
  inboundScale,
  mulberry32,
  outboundPoint,
  outboundScale,
  SOURCE_IDS,
  SOURCES,
  TUNNEL_EXIT
} from './flow-math'

/* Logo「卷页隧道」的几何与母版一致（docs/brand）：8×12 的画布，圆孔圆心 (3,4)、半径 3。 */
const MARK_SCALE = 0.36
const MARK_DEPTH = 0.9

const INBOUND_PER_KIND = 34
const OUTBOUND_PER_KIND = 24

/* 场景里要投影到页面上的锚点：来源标签与渠道标签。 */
export type AnchorId = SourceId | 'x' | 'xhs' | 'scheduled' | 'kit'

const CHANNEL_ANCHORS: Record<Exclude<AnchorId, SourceId>, { fan: [number, number]; v: number }> = {
  x: { fan: [0.95, 0.95], v: 0.36 },
  xhs: { fan: [0.1, 0.9], v: 0.42 },
  scheduled: { fan: [0.75, 0.2], v: 0.6 },
  kit: { fan: [0.05, 0.1], v: 0.62 }
}

export interface HeroSceneOptions {
  canvas: HTMLCanvasElement
  container: HTMLElement
  dark: boolean
  reducedMotion: boolean
  /* 每帧回调：锚点在容器内的像素坐标，visible 为 false 表示在画面外。 */
  onAnchors: (positions: Record<AnchorId, { x: number; y: number; visible: boolean }>) => void
}

export interface HeroSceneHandle {
  setSurge: (active: boolean) => void
  setPointer: (x: number, y: number) => void
  dispose: () => void
}

interface Particle {
  phase: number
  speed: number
  a: number
  b: number
  spin: number
  source: Vec3
}

function cardTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is unavailable')
  draw(ctx)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

function markGeometry(): THREE.ExtrudeGeometry {
  // 路径坐标沿用 SVG（y 轴向下），网格再用负的 y 缩放翻回来。
  const body = new THREE.Shape()
  body.moveTo(0, 1)
  body.absarc(1, 1, 1, Math.PI, Math.PI * 1.5, false)
  body.lineTo(4, 0)
  body.absarc(4, 4, 4, -Math.PI / 2, Math.PI / 2, false)
  body.lineTo(3, 8)
  body.absarc(3, 9, 1, -Math.PI / 2, -Math.PI, true)
  body.lineTo(2, 11)
  body.absarc(1, 11, 1, 0, Math.PI, false)
  body.closePath()
  const tunnel = new THREE.Path()
  tunnel.absarc(3, 4, 3, 0, Math.PI * 2, true)
  body.holes.push(tunnel)
  const dot = new THREE.Shape()
  dot.absarc(1, 4, 1, 0, Math.PI * 2, false)

  const geometry = new THREE.ExtrudeGeometry([body, dot], {
    depth: MARK_DEPTH / MARK_SCALE,
    bevelEnabled: true,
    bevelThickness: 0.18,
    bevelSize: 0.12,
    bevelSegments: 6,
    curveSegments: 48
  })
  // 把圆孔圆心移到原点，隧道沿 z 轴居中。
  geometry.translate(-3, -4, -MARK_DEPTH / MARK_SCALE / 2)
  return geometry
}

export function createHeroScene({
  canvas,
  container,
  dark,
  reducedMotion,
  onAnchors
}: HeroSceneOptions): HeroSceneHandle {
  const palette: CardPalette = dark ? DARK_PALETTE : LIGHT_PALETTE
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance'
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = dark ? 0.9 : 1.15

  const scene = new THREE.Scene()
  const fogColor = new THREE.Color(dark ? '#0a0b0a' : '#eeede8')
  scene.fog = new THREE.Fog(fogColor, 17, 44)
  const pmrem = new THREE.PMREMGenerator(renderer)
  const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environment = environment
  scene.environmentIntensity = dark ? 0.55 : 1

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60)
  const rig = new THREE.Group()
  scene.add(rig)

  const disposables: { dispose: () => void }[] = [renderer, pmrem, environment]

  /* ---- 玻璃 Logo ---- */
  const markGeo = markGeometry()
  const glass = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(dark ? '#cfdcae' : '#e6eed3'),
    roughness: 0.06,
    metalness: 0,
    transmission: 1,
    thickness: 1.6,
    ior: 1.42,
    attenuationColor: new THREE.Color(dark ? '#8ea05e' : '#5f7340'),
    attenuationDistance: dark ? 2.2 : 2,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    envMapIntensity: dark ? 1.1 : 1.4
  })
  const mark = new THREE.Mesh(markGeo, glass)
  mark.scale.set(MARK_SCALE, -MARK_SCALE, MARK_SCALE)
  rig.add(mark)
  disposables.push(markGeo, glass)

  /* 圆孔里的柔光，让「隧道」读得出来 */
  const glowTexture = cardTexture(128, 128, ctx => {
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    gradient.addColorStop(0, dark ? 'rgba(214,228,170,0.95)' : 'rgba(255,255,255,0.95)')
    gradient.addColorStop(0.45, dark ? 'rgba(180,195,140,0.35)' : 'rgba(255,255,255,0.4)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 128, 128)
  })
  const glowMaterial = new THREE.SpriteMaterial({
    map: glowTexture,
    transparent: true,
    depthWrite: false,
    blending: dark ? THREE.AdditiveBlending : THREE.NormalBlending,
    fog: false
  })
  const glow = new THREE.Sprite(glowMaterial)
  glow.position.set(TUNNEL_EXIT[0], 0, 0)
  glow.scale.setScalar(3.4)
  rig.add(glow)
  disposables.push(glowTexture, glowMaterial)

  /* ---- 细流的流线 ---- */
  const scratch: Vec3 = [0, 0, 0]
  const lineMaterial = new THREE.LineBasicMaterial({
    color: new THREE.Color(palette.accent),
    transparent: true,
    opacity: dark ? 0.32 : 0.28
  })
  disposables.push(lineMaterial)
  for (const id of SOURCE_IDS) {
    const points: THREE.Vector3[] = []
    for (let step = 0; step <= 60; step += 1) {
      inboundPoint(SOURCES[id], step / 60, [0, 0], scratch)
      points.push(new THREE.Vector3(scratch[0], scratch[1], scratch[2]))
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(points)
    rig.add(new THREE.Line(geometry, lineMaterial))
    disposables.push(geometry)
  }

  /* ---- 素材（细流）与成品（飞瀑）的实例化卡片 ---- */
  const random = mulberry32(20261220)
  const assetGeo = new THREE.PlaneGeometry(0.62, (0.62 * ASSET_SIZE.height) / ASSET_SIZE.width)
  const postGeo = new THREE.PlaneGeometry(0.78, (0.78 * POST_SIZE.height) / POST_SIZE.width)
  disposables.push(assetGeo, postGeo)

  const cardMaterial = (texture: THREE.Texture) => {
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      toneMapped: false
    })
    disposables.push(texture, material)
    return material
  }

  const inbound = ASSET_KINDS.map(kind => {
    const texture = cardTexture(ASSET_SIZE.width, ASSET_SIZE.height, ctx => drawAsset(ctx, kind, palette))
    const mesh = new THREE.InstancedMesh(assetGeo, cardMaterial(texture), INBOUND_PER_KIND)
    mesh.frustumCulled = false
    rig.add(mesh)
    const particles: Particle[] = Array.from({ length: INBOUND_PER_KIND }, () => {
      const angle = random() * Math.PI * 2
      const radius = Math.sqrt(random())
      return {
        phase: random(),
        speed: 0.07 + random() * 0.035,
        a: Math.cos(angle) * radius,
        b: Math.sin(angle) * radius,
        spin: (random() - 0.5) * 1.6,
        source: SOURCES[SOURCE_IDS[Math.floor(random() * SOURCE_IDS.length)] ?? 'extension']
      }
    })
    return { mesh, particles }
  })

  const outbound = POST_KINDS.map(kind => {
    const texture = cardTexture(POST_SIZE.width, POST_SIZE.height, ctx => drawPost(ctx, kind, palette))
    const mesh = new THREE.InstancedMesh(postGeo, cardMaterial(texture), OUTBOUND_PER_KIND)
    mesh.frustumCulled = false
    rig.add(mesh)
    const particles: Particle[] = Array.from({ length: OUTBOUND_PER_KIND }, () => ({
      phase: random(),
      speed: 0.11 + random() * 0.07,
      a: random() * 1.5 - 0.5,
      b: random() * 1.3 - 0.3,
      spin: (random() - 0.5) * 1.2,
      source: TUNNEL_EXIT
    }))
    return { mesh, particles }
  })

  /* ---- 飞瀑的水雾 ---- */
  const MIST = 420
  const mistSeeds = Array.from({ length: MIST }, () => ({
    phase: random(),
    speed: 0.14 + random() * 0.12,
    a: random() * 1.6 - 0.55,
    b: random() * 1.4 - 0.4
  }))
  const mistPositions = new Float32Array(MIST * 3)
  const mistGeo = new THREE.BufferGeometry()
  const mistAttribute = new THREE.BufferAttribute(mistPositions, 3)
  mistGeo.setAttribute('position', mistAttribute)
  const mistMaterial = new THREE.PointsMaterial({
    color: new THREE.Color(dark ? '#d5e2b4' : '#7d8f55'),
    size: 0.05,
    transparent: true,
    opacity: dark ? 0.75 : 0.55,
    depthWrite: false
  })
  const mist = new THREE.Points(mistGeo, mistMaterial)
  mist.frustumCulled = false
  rig.add(mist)
  disposables.push(mistGeo, mistMaterial)

  /* ---- 布局：宽屏时场景偏右给文字让位，窄屏时居中并拉远 ---- */
  let width = 1
  let height = 1
  let raf = 0
  let drawStill: (() => void) | null = null
  const resize = () => {
    width = Math.max(1, container.clientWidth)
    height = Math.max(1, container.clientHeight)
    renderer.setSize(width, height, false)
    const aspect = width / height
    camera.aspect = aspect
    const wide = aspect > 1.25
    if (wide) {
      camera.position.set(0, 0.5, 15)
      camera.lookAt(0, -0.3, 0)
      rig.position.set(Math.min(3.4, aspect * 1.55), 0.9, 0)
    } else {
      // 竖屏：文字在上半屏，场景拉远并下移到下半屏。
      const distance = 17 + (1.25 - aspect) * 9
      camera.position.set(0, 0, distance)
      camera.lookAt(0, 0, 0)
      rig.position.set(0.2, -distance * 0.13, 0)
    }
    camera.updateProjectionMatrix()
    // 循环没在跑（减少动态效果、离开视口）时，尺寸变化后补画一帧。
    if (!raf) drawStill?.()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()

  /* ---- 交互状态 ---- */
  const baseYaw = 0.36
  const pointer = { x: 0, y: 0 }
  const eased = { x: 0, y: 0 }
  let surgeTarget = 0
  let surge = 0
  let clock = 0

  const dummy = new THREE.Object3D()
  const inverseRig = new THREE.Quaternion()
  const billboard = new THREE.Quaternion()
  const wobble = new THREE.Quaternion()
  const euler = new THREE.Euler()
  const projected = new THREE.Vector3()
  const anchors = {} as Record<AnchorId, { x: number; y: number; visible: boolean }>

  const project = (id: AnchorId, local: Vec3) => {
    projected.set(local[0], local[1], local[2])
    rig.localToWorld(projected).project(camera)
    anchors[id] = {
      x: (projected.x * 0.5 + 0.5) * width,
      y: (-projected.y * 0.5 + 0.5) * height,
      visible: projected.z < 1 && Math.abs(projected.x) < 1.05 && Math.abs(projected.y) < 1.05
    }
  }

  const frame = (dt: number) => {
    clock += dt
    const time = clock
    surge = approach(surge, surgeTarget, dt)
    const flow = dt * (1 + surge * 3.2)
    eased.x = approach(eased.x, pointer.x, dt, 3)
    eased.y = approach(eased.y, pointer.y, dt, 3)
    rig.rotation.set(-0.05 + eased.y * 0.07, baseYaw + eased.x * 0.16, 0)
    rig.updateMatrixWorld()
    inverseRig.copy(rig.quaternion).invert()
    billboard.copy(inverseRig).multiply(camera.quaternion)

    mark.rotation.z = Math.sin(time * 0.5) * 0.025
    glow.scale.setScalar(3.4 + surge * 1.6 + Math.sin(time * 1.7) * 0.12)

    for (const { mesh, particles } of inbound) {
      particles.forEach((particle, index) => {
        particle.phase = (particle.phase + particle.speed * flow) % 1
        const u = particle.phase
        inboundPoint(particle.source, u, [particle.a, particle.b], scratch)
        dummy.position.set(scratch[0], scratch[1], scratch[2])
        euler.set(
          Math.sin(time * 0.6 + index) * 0.35,
          particle.spin * (1 - u) + Math.cos(time * 0.4 + index) * 0.3,
          particle.spin * 0.4
        )
        dummy.quaternion.copy(billboard).multiply(wobble.setFromEuler(euler))
        dummy.scale.setScalar(inboundScale(u))
        dummy.updateMatrix()
        mesh.setMatrixAt(index, dummy.matrix)
      })
      mesh.instanceMatrix.needsUpdate = true
    }

    for (const { mesh, particles } of outbound) {
      particles.forEach((particle, index) => {
        particle.phase = (particle.phase + particle.speed * flow) % 1
        const v = particle.phase
        outboundPoint([particle.a, particle.b], v, scratch)
        dummy.position.set(scratch[0], scratch[1], scratch[2])
        euler.set(particle.spin * v * 0.6, particle.spin * (1 - v) * 0.9, particle.spin * 0.25 * v)
        dummy.quaternion.copy(billboard).multiply(wobble.setFromEuler(euler))
        dummy.scale.setScalar(outboundScale(v))
        dummy.updateMatrix()
        mesh.setMatrixAt(index, dummy.matrix)
      })
      mesh.instanceMatrix.needsUpdate = true
    }

    mistSeeds.forEach((seed, index) => {
      seed.phase = (seed.phase + seed.speed * flow) % 1
      outboundPoint([seed.a, seed.b], seed.phase, scratch)
      mistPositions[index * 3] = scratch[0]
      mistPositions[index * 3 + 1] = scratch[1] - seed.phase * 0.4
      mistPositions[index * 3 + 2] = scratch[2]
    })
    mistAttribute.needsUpdate = true

    renderer.render(scene, camera)

    for (const id of SOURCE_IDS) project(id, inboundPoint(SOURCES[id], 0.3, [0, 0], scratch))
    for (const [id, anchor] of Object.entries(CHANNEL_ANCHORS)) {
      project(id as AnchorId, outboundPoint(anchor.fan, anchor.v, scratch))
    }
    onAnchors(anchors)
  }

  /* ---- 渲染循环：离开视口或标签页隐藏时暂停 ---- */
  let last = 0
  let visible = true
  const loop = (now: number) => {
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016)
    last = now
    frame(dt)
    raf = requestAnimationFrame(loop)
  }
  const start = () => {
    if (raf || reducedMotion || !visible || document.hidden) return
    last = 0
    raf = requestAnimationFrame(loop)
  }
  const stop = () => {
    cancelAnimationFrame(raf)
    raf = 0
  }
  const intersection = new IntersectionObserver(entries => {
    visible = entries.some(entry => entry.isIntersecting)
    if (visible) start()
    else stop()
  })
  intersection.observe(container)
  const onVisibility = () => (document.hidden ? stop() : start())
  document.addEventListener('visibilitychange', onVisibility)

  // 先画一帧：减少动态效果时停在这一帧。
  drawStill = () => frame(0)
  frame(0.016)
  start()

  return {
    setSurge: active => {
      surgeTarget = active ? 1 : 0
    },
    setPointer: (x, y) => {
      pointer.x = x
      pointer.y = y
    },
    dispose: () => {
      stop()
      observer.disconnect()
      intersection.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      for (const item of disposables) item.dispose()
    }
  }
}
