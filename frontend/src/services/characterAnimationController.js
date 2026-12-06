export const AnimationState = Object.freeze({
  BREATHING: 'BREATHING',
  RANDOM_ACTION: 'RANDOM_ACTION',
  IDLE: 'IDLE',
  GREETING: 'GREETING',
  INTERACTIVE: 'INTERACTIVE'
})

export class CharacterAnimationController {

  constructor({
    inactivityDelay = 30000,
    onPlayAnimation = () => {}
  } = {}) {

    this.inactivityDelay = inactivityDelay
    this.onPlayAnimation = onPlayAnimation

    this.randomActions = [
      'waving',
      'looking',
      'handshake'
    ]

    this.currentState = AnimationState.IDLE
    this.currentAnimation = null

    this.lastActivity = performance.now()

    this.assistantStatus = 'ready'

    this.isSleeping = false
    this.isGreeting = false
    this.started = false
  }


  // Démarrer le contrôleur

  start(status = 'ready') {
    this.started = true

    this.lastActivity = performance.now()

    this.assistantStatus = status

    this.playInteractiveAnimation()
  }


  // Sélectionner une animation aléatoire

  getRandomAction() {
    const index = Math.floor(
      Math.random() * this.randomActions.length
    )

    return this.randomActions[index]
  }


  // Demander la lecture d'une animation

  playAnimation(name, loop = true, force = false) {

    if (
      !force &&
      this.currentAnimation === name
    ) {
      return
    }

    this.currentAnimation = name

    console.log(
      '[Animation Engine]',
      this.currentState,
      '| Animation :',
      name,
      '| Boucle :',
      loop
    )

    this.onPlayAnimation(name, {
      loop,
      force
    })
  }


  // Animation associée à l'état du chatbot

  playInteractiveAnimation() {

    const statusAnimations = {
      ready: 'idle',
      listening: 'idle',
      thinking: 'looking',
      preparingSpeech: 'looking',
      speaking: 'talking',
      error: 'idle'
    }

    this.currentState =
      this.assistantStatus === 'ready'
        ? AnimationState.IDLE
        : AnimationState.INTERACTIVE

    const animation =
      statusAnimations[this.assistantStatus] || 'idle'

    this.playAnimation(animation, true)
  }


  // Détecter une interaction de l'utilisateur

  registerActivity() {

    this.lastActivity = performance.now()

    if (!this.started) return

    if (this.isSleeping) {
      this.wakeUp()
    }
  }


  // Actualiser l'état du chatbot

  setAssistantStatus(status) {

    if (this.assistantStatus === status) {
      return
    }

    this.assistantStatus = status

    this.lastActivity = performance.now()

    if (!this.started) return

    if (this.isSleeping) {
      this.wakeUp()
    }

    // La parole est prioritaire sur la salutation

    if (status === 'speaking' || status === 'error') {

      this.isGreeting = false

      this.playInteractiveAnimation()

      return
    }

    // Laisser terminer la salutation

    if (this.isGreeting) {
      return
    }

    this.playInteractiveAnimation()
  }


  // Entrer en mode veille

  enterSleepMode() {

    if (this.isSleeping || this.isGreeting) {
      return
    }

    if (this.assistantStatus !== 'ready') {
      return
    }

    this.isSleeping = true

    this.currentState = AnimationState.BREATHING

    console.log('[Animation Engine] Mode veille activé')

    this.playAnimation('idle', false, true)
  }


  // Sortir du mode veille

  wakeUp() {

    if (!this.isSleeping) return

    this.isSleeping = false

    this.lastActivity = performance.now()

    console.log('[Animation Engine] Sortie de veille')

    // Ne pas interrompre une réponse vocale
    // ou masquer un état d'erreur

    if (
      this.assistantStatus === 'speaking' ||
      this.assistantStatus === 'error'
    ) {
      this.isGreeting = false

      this.playInteractiveAnimation()

      return
    }

    this.isGreeting = true

    this.currentState = AnimationState.GREETING

    this.playAnimation('waving', false, true)
  }


  // Appelé lorsque Three.js termine une animation

  onAnimationComplete(animationName) {

    if (!this.started) return

    if (animationName !== this.currentAnimation) {
      return
    }

    // Fin de la salutation

    if (this.isGreeting) {

      this.isGreeting = false

      this.lastActivity = performance.now()

      this.playInteractiveAnimation()

      return
    }

    // Alternance respiration / action aléatoire

    if (!this.isSleeping) return

    switch (this.currentState) {

      case AnimationState.BREATHING:

        this.currentState =
          AnimationState.RANDOM_ACTION

        this.playAnimation(
          this.getRandomAction(),
          false,
          true
        )

        break

      case AnimationState.RANDOM_ACTION:

        this.currentState =
          AnimationState.BREATHING

        this.playAnimation(
          'idle',
          false,
          true
        )

        break

      default:
        break
    }
  }


  // Vérifier le délai d'inactivité

  update() {

    if (!this.started) return

    if (
      this.isSleeping ||
      this.isGreeting ||
      this.assistantStatus !== 'ready'
    ) {
      return
    }

    const elapsed =
      performance.now() - this.lastActivity

    if (elapsed >= this.inactivityDelay) {
      this.enterSleepMode()
    }
  }


  // Arrêter le contrôleur

  dispose() {

    this.started = false

    this.isSleeping = false

    this.isGreeting = false

    this.currentAnimation = null

    this.onPlayAnimation = () => {}
  }


  // Accesseurs

  getCurrentState() {
    return this.currentState
  }

  getCurrentAnimation() {
    return this.currentAnimation
  }

  getIsSleeping() {
    return this.isSleeping
  }
}