<template>
  <div class="mascot-container">
    <div ref="canvasContainer" class="mascot-canvas"></div>

    <div v-if="isLoading" class="mascot-message">
      {{ english ? 'Loading mascot...' : 'Chargement de la mascotte...' }}
    </div>

    <div v-if="loadError" class="mascot-message mascot-error">
      {{ english ? 'Mascot unavailable' : 'Mascotte indisponible' }}
    </div>
  </div>
</template>

<script setup>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import {
  CharacterAnimationController
} from './services/characterAnimationController.js'

const props = defineProps({
  assistantStatus: {
    type: String,
    default: 'ready'
  },

  english: {
    type: Boolean,
    default: false
  }
})

const canvasContainer = ref(null)
const isLoading = ref(true)
const loadError = ref(false)

let scene = null
let camera = null
let renderer = null
let model = null
let groundShadow = null
let mixer = null
let clock = null
let animationFrame = null
let resizeObserver = null
let disposed = false

const animations = {}
let animationController = null
let currentAction = null

const ANIMATION_FADE_DURATION = 0.2


// Adapter la taille du rendu

function resizeRenderer() {
  if (!canvasContainer.value || !renderer || !camera) return

  const width = canvasContainer.value.clientWidth
  const height = canvasContainer.value.clientHeight

  if (width === 0 || height === 0) return

  renderer.setSize(width, height)

  camera.aspect = width / height
  camera.updateProjectionMatrix()

  if (model) {
    frameModel()
  }
}

function createGroundShadow() {
  const canvas = document.createElement('canvas')

  canvas.width = 128
  canvas.height = 128

  const context = canvas.getContext('2d')

  const gradient = context.createRadialGradient(
    64, 64, 0,
    64, 64, 64
  )

  gradient.addColorStop(0, 'rgba(0, 0, 0, 0.35)')
  gradient.addColorStop(0.4, 'rgba(0, 0, 0, 0.22)')
  gradient.addColorStop(0.75, 'rgba(0, 0, 0, 0.08)')
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)')

  context.fillStyle = gradient
  context.fillRect(0, 0, 128, 128)

  const texture = new THREE.CanvasTexture(canvas)

  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    opacity: 0.8
  })

  groundShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    material
  )

  groundShadow.rotation.x = -Math.PI / 2

  scene.add(groundShadow)
}

// Centrer et cadrer automatiquement la mascotte

function frameModel() {
  if (!model || !camera) return

  model.updateMatrixWorld(true)

  model.traverse((child) => {
    if (child.isSkinnedMesh) {
      child.skeleton.update()
      child.computeBoundingBox()
      child.computeBoundingSphere()
    }
  })

  const box = new THREE.Box3().setFromObject(
    model,
    true
  )

  const size = box.getSize(new THREE.Vector3())
  const center = box.getCenter(new THREE.Vector3())

  if (groundShadow) {
  groundShadow.position.set(
    center.x,
    box.min.y - size.y * 0.005,
    center.z
  )

  groundShadow.scale.set(
    size.x * 1.15,
    size.z * 1.5,
    1
  )
}

  const verticalFov = THREE.MathUtils.degToRad(
    camera.fov
  )

  const horizontalFov = 2 * Math.atan(
    Math.tan(verticalFov / 2) * camera.aspect
  )

  const distanceHeight =
    size.y / (2 * Math.tan(verticalFov / 2))

  const distanceWidth =
    size.x / (2 * Math.tan(horizontalFov / 2))

  const distance =
    Math.max(distanceHeight, distanceWidth) * 1.02
    + size.z / 2

  camera.position.set(
    center.x,
    center.y,
    center.z + distance
  )

  camera.near = Math.max(0.001, distance / 100)
  camera.far = distance * 100

  camera.lookAt(center)
  camera.updateProjectionMatrix()

  console.log('Dimensions mascotte :', size)
  console.log('Centre mascotte :', center)
  console.log('Distance caméra :', distance)
}

function playMascotAnimation(
  name,
  { loop = true, force = false } = {}
) {

  const nextAction = animations[name]

  if (!nextAction) {
    console.warn('Animation introuvable :', name)
    return
  }

  if (currentAction === nextAction && !force) {
    return
  }

  const previousAction = currentAction

  // Préparer la nouvelle animation

  nextAction.reset()

  nextAction.enabled = true

  nextAction.setEffectiveTimeScale(1)
  nextAction.setEffectiveWeight(1)

  nextAction.setLoop(
    loop ? THREE.LoopRepeat : THREE.LoopOnce,
    loop ? Infinity : 1
  )

  nextAction.clampWhenFinished = !loop

  nextAction.play()

  // Transition progressive

  if (
    previousAction &&
    previousAction !== nextAction
  ) {

    const fadeDuration = Math.min(
      ANIMATION_FADE_DURATION,
      nextAction.getClip().duration / 3
    )

    nextAction.crossFadeFrom(
      previousAction,
      fadeDuration,
      false
    )
  }

  currentAction = nextAction
}


function handleAnimationFinished(event) {

  if (event.action !== currentAction) {
    return
  }

  animationController?.onAnimationComplete(
    event.action.getClip().name
  )
}


function registerUserActivity() {

  animationController?.registerActivity()
}


watch(
  () => props.assistantStatus,
  (status) => {

    animationController?.setAssistantStatus(status)
  }
)

// Boucle de rendu

function animate() {

  if (disposed) return

  animationFrame = requestAnimationFrame(animate)

  const delta = Math.min(clock.getDelta(), 0.1)

  if (animationController) {
    animationController.update()
  }

  if (mixer) {
    mixer.update(delta)
  }

  renderer.render(scene, camera)
}


// Libérer les ressources d'un modèle

function disposeModel(object) {
  if (!object) return

  const geometries = new Set()
  const materials = new Set()
  const textures = new Set()
  const skeletons = new Set()

  object.traverse((child) => {
    if (child.isSkinnedMesh && child.skeleton) {
      skeletons.add(child.skeleton)
    }

    if (!child.isMesh) return

    if (child.geometry) {
      geometries.add(child.geometry)
    }

    const childMaterials = Array.isArray(child.material)
      ? child.material
      : [child.material]

    for (const material of childMaterials) {
      if (!material) continue

      materials.add(material)

      for (const value of Object.values(material)) {
        if (value?.isTexture) {
          textures.add(value)
        }
      }
    }
  })

  textures.forEach(texture => texture.dispose())
  materials.forEach(material => material.dispose())
  geometries.forEach(geometry => geometry.dispose())
  skeletons.forEach(skeleton => skeleton.dispose())
}


// Initialisation de Three.js

onMounted(async () => {
  try {
    scene = new THREE.Scene()

    scene.background = new THREE.Color(0xffffff)

    camera = new THREE.PerspectiveCamera(
      35,
      1,
      0.01,
      100
    )

    camera.position.set(0, 1, 4)

    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false
    })

    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, 1.5)
    )

    renderer.outputColorSpace = THREE.SRGBColorSpace

    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1

    canvasContainer.value.appendChild(
      renderer.domElement
    )


    // Éclairage général

    const ambientLight = new THREE.AmbientLight(
      0xffffff,
      1.5
    )

    scene.add(ambientLight)


    // Éclairage principal

    const mainLight = new THREE.DirectionalLight(
      0xffffff,
      2.5
    )

    mainLight.position.set(3, 5, 5)

    scene.add(mainLight)


    // Éclairage secondaire

    const fillLight = new THREE.DirectionalLight(
      0xffffff,
      1
    )

    fillLight.position.set(-3, 2, 3)

    scene.add(fillLight)


    // Éclairage arrière

    const backLight = new THREE.DirectionalLight(
      0xffffff,
      1.5
    )

    backLight.position.set(0, 4, -4)

    scene.add(backLight)


    // Gestion du redimensionnement

    resizeObserver = new ResizeObserver(
      resizeRenderer
    )

    resizeObserver.observe(canvasContainer.value)

    resizeRenderer()


    // Chargement du modèle GLB

    const loader = new GLTFLoader()

    const gltf = await loader.loadAsync(
      '/mascot/mascot.glb'
    )

    if (disposed) {
      disposeModel(gltf.scene)
      return
    }

    model = gltf.scene

    scene.add(model)

    model.updateMatrixWorld(true)


    // Préparation des animations

    mixer = new THREE.AnimationMixer(model)

    for (const clip of gltf.animations) {
      animations[clip.name] = mixer.clipAction(clip)

      console.log(
        'Animation mascotte chargée :',
        clip.name,
        '| Durée :',
        clip.duration.toFixed(2),
        'secondes'
      )
    }


    // Démarrage de l'animation de repos

   // Vérifier les animations nécessaires

const requiredAnimations = [
  'idle',
  'looking',
  'talking',
  'waving',
  'handshake'
]

for (const name of requiredAnimations) {

  if (!animations[name]) {

    throw new Error(
      `Animation ${name} introuvable.`
    )
  }
}


// Écouter la fin des animations

mixer.addEventListener(
  'finished',
  handleAnimationFinished
)


// Initialiser le cadrage dans la pose de repos

playMascotAnimation('idle', {
  loop: true
})

mixer.update(0)

createGroundShadow()

frameModel()


// Initialiser le contrôleur d'animation

animationController =
  new CharacterAnimationController({

    inactivityDelay: 30000,

    onPlayAnimation: playMascotAnimation
  })

animationController.start(
  props.assistantStatus
)


// Détecter les interactions de l'utilisateur

window.addEventListener(
  'pointerdown',
  registerUserActivity
)

window.addEventListener(
  'keydown',
  registerUserActivity
)


// Initialiser l'horloge

clock = new THREE.Clock()

    isLoading.value = false

    console.log('Mascotte 3D prête !')

    animate()

  } catch (error) {
    if (disposed) return

    console.error(
      'Erreur de chargement de la mascotte :',
      error
    )

    isLoading.value = false
    loadError.value = true
  }
})


// Nettoyage lors de la destruction du composant

onBeforeUnmount(() => {
  disposed = true

  window.removeEventListener(
  'pointerdown',
  registerUserActivity
)

window.removeEventListener(
  'keydown',
  registerUserActivity
)

if (animationController) {

  animationController.dispose()

  animationController = null
}

if (mixer) {

  mixer.removeEventListener(
    'finished',
    handleAnimationFinished
  )
}

currentAction = null

  if (animationFrame !== null) {
    cancelAnimationFrame(animationFrame)
  }

  if (resizeObserver) {
    resizeObserver.disconnect()
  }

  if (mixer) {
    mixer.stopAllAction()

    if (model) {
      mixer.uncacheRoot(model)
    }
  }

  if (model) {
    disposeModel(model)
  }
if (groundShadow) {
  groundShadow.geometry.dispose()
  groundShadow.material.map.dispose()
  groundShadow.material.dispose()

  groundShadow.removeFromParent()
  groundShadow = null
}
  if (scene) {
    scene.clear()
  }

  if (renderer) {
    renderer.dispose()
    renderer.forceContextLoss()
    renderer.domElement.remove()
  }

  model = null
  mixer = null
  renderer = null
  scene = null
  camera = null
})
</script>

<style scoped>
.mascot-container {
  position: relative;

  flex: 1;

  width: 100%;
  height: 100%;

  min-width: 0;
  min-height: 0;

  overflow: hidden;

  background: #ffffff;
}

.mascot-canvas {
  position: absolute;

  inset: 0;

  width: 100%;
  height: 100%;
}

.mascot-canvas :deep(canvas) {
  display: block;

  width: 100%;
  height: 100%;
}

.mascot-message {
  position: absolute;

  inset: 0;

  display: flex;

  align-items: center;
  justify-content: center;

  padding: 12px;

  color: #777777;

  font-size: 16px;
  font-weight: 600;

  text-align: center;

  pointer-events: none;
}

.mascot-error {
  color: #8f001a;
}
</style>