import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  CharacterAnimationController,
  AnimationState
} from '../src/services/characterAnimationController.js'


// Créer un contrôleur indépendant pour chaque test

function createController(status = 'ready') {

  const playedAnimations = []

  const controller = new CharacterAnimationController({
    inactivityDelay: 30000,

    onPlayAnimation: (name, options) => {
      playedAnimations.push({
        name,
        ...options
      })
    }
  })

  controller.start(status)

  return {
    controller,
    playedAnimations
  }
}


// Simuler 31 secondes d'inactivité

function simulateInactivity(controller) {

  controller.lastActivity = performance.now() - 31000

  controller.update()
}


// TEST 1 — Initialisation

test('Initialisation en mode interactif', () => {

  const { controller } = createController()

  assert.equal(
    controller.getCurrentState(),
    AnimationState.IDLE
  )

  assert.equal(
    controller.getCurrentAnimation(),
    'idle'
  )

  assert.equal(
    controller.getIsSleeping(),
    false
  )
})


// TEST 2 — Pas de veille avant 30 secondes

test('Pas de veille avant 30 secondes', () => {

  const { controller } = createController()

  controller.lastActivity = performance.now() - 15000

  controller.update()

  assert.equal(
    controller.getIsSleeping(),
    false
  )
})


// TEST 3 — Activation du mode veille

test('Activation du mode veille après 30 secondes', () => {

  const { controller, playedAnimations } = createController()

  simulateInactivity(controller)

  assert.equal(
    controller.getIsSleeping(),
    true
  )

  assert.equal(
    controller.getCurrentState(),
    AnimationState.BREATHING
  )

  assert.equal(
    controller.getCurrentAnimation(),
    'idle'
  )

  assert.equal(
    playedAnimations.at(-1).loop,
    false
  )
})


// TEST 4 — Sélection d'une action aléatoire

test('Sélection d’une animation aléatoire en veille', () => {

  const { controller } = createController()

  simulateInactivity(controller)

  controller.onAnimationComplete('idle')

  assert.equal(
    controller.getCurrentState(),
    AnimationState.RANDOM_ACTION
  )

  assert.ok(
    ['waving', 'looking', 'handshake'].includes(
      controller.getCurrentAnimation()
    )
  )
})


// TEST 5 — Retour à la respiration

test('Retour à la respiration après une action aléatoire', () => {

  const { controller } = createController()

  simulateInactivity(controller)

  controller.onAnimationComplete('idle')

  const action = controller.getCurrentAnimation()

  controller.onAnimationComplete(action)

  assert.equal(
    controller.getCurrentState(),
    AnimationState.BREATHING
  )

  assert.equal(
    controller.getCurrentAnimation(),
    'idle'
  )
})


// TEST 6 — Talking interdit en veille

test('Aucune animation talking en veille', () => {

  const { controller } = createController()

  simulateInactivity(controller)

  for (let i = 0; i < 100; i++) {

    controller.onAnimationComplete('idle')

    const action = controller.getCurrentAnimation()

    assert.ok(
      ['waving', 'looking', 'handshake'].includes(action)
    )

    controller.onAnimationComplete(action)
  }
})


// TEST 7 — Sortie de veille

test('Sortie de veille avec une salutation', () => {

  const { controller, playedAnimations } = createController()

  simulateInactivity(controller)

  controller.registerActivity()

  assert.equal(
    controller.getIsSleeping(),
    false
  )

  assert.equal(
    controller.getCurrentState(),
    AnimationState.GREETING
  )

  assert.equal(
    controller.getCurrentAnimation(),
    'waving'
  )

  assert.equal(
    playedAnimations.at(-1).loop,
    false
  )
})


// TEST 8 — Fin de la salutation

test('Retour au mode interactif après la salutation', () => {

  const { controller } = createController()

  simulateInactivity(controller)

  controller.registerActivity()

  controller.onAnimationComplete('waving')

  assert.equal(
    controller.getCurrentState(),
    AnimationState.IDLE
  )

  assert.equal(
    controller.getCurrentAnimation(),
    'idle'
  )
})


// TEST 9 — Priorité de la parole

test('La parole interrompt la salutation', () => {

  const { controller } = createController()

  simulateInactivity(controller)

  controller.registerActivity()

  controller.setAssistantStatus('speaking')

  assert.equal(
    controller.getCurrentState(),
    AnimationState.INTERACTIVE
  )

  assert.equal(
    controller.getCurrentAnimation(),
    'talking'
  )
})


// TEST 10 — Pas de veille pendant une interaction

test('Aucune veille pendant un état actif', () => {

  const activeStatuses = [
    'listening',
    'thinking',
    'preparingSpeech',
    'speaking',
    'error'
  ]

  for (const status of activeStatuses) {

    const { controller } = createController(status)

    simulateInactivity(controller)

    assert.equal(
      controller.getIsSleeping(),
      false,
      `Veille inattendue pendant ${status}`
    )
  }
})


// TEST 11 — Correspondance des animations

test('Correspondance entre les états et les animations', () => {

  const { controller } = createController()

  const expectedAnimations = {
    ready: 'idle',
    listening: 'idle',
    thinking: 'looking',
    preparingSpeech: 'looking',
    speaking: 'talking',
    error: 'idle'
  }

  for (const [status, animation] of Object.entries(
    expectedAnimations
  )) {

    controller.setAssistantStatus(status)

    assert.equal(
      controller.getCurrentAnimation(),
      animation
    )
  }
})


// TEST 12 — Réinitialisation du délai

test('Une interaction réinitialise le délai de veille', () => {

  const { controller } = createController()

  controller.lastActivity = performance.now() - 29000

  controller.registerActivity()

  controller.update()

  assert.equal(
    controller.getIsSleeping(),
    false
  )

  assert.ok(
    performance.now() - controller.lastActivity < 1000
  )
})


// TEST 13 — Ignorer une ancienne animation terminée

test('Ignorer la fin d’une animation interrompue', () => {

  const { controller } = createController()

  simulateInactivity(controller)

  controller.registerActivity()

  controller.setAssistantStatus('speaking')

  controller.onAnimationComplete('waving')

  assert.equal(
    controller.getCurrentAnimation(),
    'talking'
  )
})


// TEST 14 — Arrêt du contrôleur

test('Arrêt propre du contrôleur', () => {

  const { controller, playedAnimations } = createController()

  controller.dispose()

  const previousCount = playedAnimations.length

  simulateInactivity(controller)

  controller.registerActivity()

  controller.onAnimationComplete('idle')

  assert.equal(
    playedAnimations.length,
    previousCount
  )

  assert.equal(
    controller.getIsSleeping(),
    false
  )

  assert.equal(
    controller.getCurrentAnimation(),
    null
  )
})