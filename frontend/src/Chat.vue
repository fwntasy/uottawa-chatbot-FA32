<script setup>
import { ref, computed, nextTick, onMounted, onUnmounted, watch } from 'vue'
import axios from 'axios'
import QRCode from 'qrcode'

import {
  startListening,
  stopListening,
  isSpeechRecognitionSupported,
  preloadWhisper
} from './services/speechToText.js'

import { marked } from 'marked'
import DOMPurify from 'dompurify'

import Mascot from './Mascot.vue'
import TouchKeyboard from './TouchKeyboard.vue'

const qrImage = ref('')
const qrExpiresAt = ref('')
const qrLoading = ref(false)
const qrError = ref('')

const API_URL = `http://${window.location.hostname}:3000/api`
const STORAGE_KEY = 'uottawa_conversation_id'

// =========================================
// Compensation holographique
// =========================================

const HOLOGRAM_STORAGE_KEY = 'uottawa_hologram_enabled'
const HOLOGRAM_SCALE_KEY = 'uottawa_hologram_scale'

const DEFAULT_HOLOGRAM_SCALE = 256 / 81

const hologramEnabled = ref(
  localStorage.getItem(HOLOGRAM_STORAGE_KEY) === 'true'
)

const savedScale = Number(
  localStorage.getItem(HOLOGRAM_SCALE_KEY)
)

const hologramScale = ref(
  savedScale >= 0.5 && savedScale <= 5
    ? savedScale
    : DEFAULT_HOLOGRAM_SCALE
)

const hologramStyle = computed(() => ({
  '--hologram-scale': hologramScale.value,
  '--hologram-max-width': `${100 / hologramScale.value}vw`
}))

function toggleHologram() {
  hologramEnabled.value = !hologramEnabled.value
}

function adjustHologram(amount) {
  hologramScale.value = Math.min(
    5,
    Math.max(
      0.5,
      Number((hologramScale.value + amount).toFixed(4))
    )
  )
}

function resetHologram() {
  hologramScale.value = DEFAULT_HOLOGRAM_SCALE
}

watch(hologramEnabled, (value) => {
  localStorage.setItem(
    HOLOGRAM_STORAGE_KEY,
    String(value)
  )

  console.log('Mode holographique :', value)
})

watch(hologramScale, (value) => {
  localStorage.setItem(
    HOLOGRAM_SCALE_KEY,
    String(value)
  )

  console.log(
    'Coefficient holographique :',
    value.toFixed(4)
  )
})

// Raccourcis clavier

function handleHologramKeyboard(event) {
  if (!event.altKey) return

  switch (event.key.toLowerCase()) {
    case 'h':
      event.preventDefault()
      if (!event.repeat) toggleHologram()
      break

    case 'arrowright':
      event.preventDefault()
      adjustHologram(0.05)
      break

    case 'arrowleft':
      event.preventDefault()
      adjustHologram(-0.05)
      break

    case 'r':
      event.preventDefault()
      resetHologram()
      break
  }
}

onMounted(() => {
  window.addEventListener(
    'keydown',
    handleHologramKeyboard
  )
})

onUnmounted(() => {
  window.removeEventListener(
    'keydown',
    handleHologramKeyboard
  )
})

// =========================================
// Variables principales
// =========================================

const message = ref('')
const loading = ref(false)

// Clavier tactile

const keyboardVisible = ref(false)
const messageInput = ref(null)
const caretPosition = ref(0)
const selectionEnd = ref(0)

const isSpeaking = ref(false)
const isPreparingSpeech = ref(false)
const assistantError = ref(false)

const languageMode = ref('auto')
const interfaceMode = ref('voice')

const isListening = ref(false)
const isTranscribing = ref(false)
const isStartingListening = ref(false)

const subtitle = ref('')
const activeVoiceRoute = ref(null)

const isWhisperLoading = ref(false)
const isWhisperReady = ref(false)

const sessionReady = ref(false)
const sessionError = ref('')
const conversationId = ref(null)

const english = computed(() => languageMode.value === 'en')

// =========================================
// État de l'assistant
// =========================================

const assistantStatus = computed(() => {
  if (assistantError.value || sessionError.value) return 'error'

  if (isSpeaking.value) return 'speaking'

  if (isPreparingSpeech.value) return 'preparingSpeech'

  if (
    loading.value ||
    isTranscribing.value ||
    isStartingListening.value ||
    !sessionReady.value
  ) return 'thinking'

  if (isListening.value) return 'listening'

  return 'ready'
})

const assistantStatusText = computed(() => {
  const labels = {
    ready: english.value ? 'Ready' : 'Prêt',

    listening: english.value
      ? 'Listening...'
      : 'Écoute...',

    thinking: english.value
      ? 'Thinking...'
      : 'Réflexion...',

    preparingSpeech: english.value
      ? 'Preparing speech...'
      : 'Préparation vocale...',

    speaking: english.value
      ? 'Speaking...'
      : 'Parole...',

    error: english.value ? 'Error' : 'Erreur'
  }

  return labels[assistantStatus.value]
})

// =========================================
// Protection contre les interactions
// simultanées
// =========================================

const interactionBlocked = computed(() => {
  return (
    loading.value ||
    isSpeaking.value ||
    isPreparingSpeech.value ||
    isTranscribing.value ||
    isStartingListening.value ||
    qrLoading.value ||
    !!qrImage.value ||
    !sessionReady.value
  )
})

const resetBlocked = computed(() => {
  return (
    loading.value ||
    isSpeaking.value ||
    isPreparingSpeech.value ||
    isTranscribing.value ||
    isStartingListening.value ||
    isListening.value ||
    qrLoading.value ||
    (!sessionReady.value && !sessionError.value)
  )
})

// =========================================
// Gestion du clavier tactile
// =========================================

function syncKeyboardSelection() {
  const input = messageInput.value

  if (!input) return

  caretPosition.value =
    input.selectionStart ?? message.value.length

  selectionEnd.value =
    input.selectionEnd ?? caretPosition.value
}

function openKeyboard() {
  if (
    interfaceMode.value !== 'written' ||
    interactionBlocked.value ||
    isListening.value
  ) return

  syncKeyboardSelection()

  keyboardVisible.value = true
}

function closeKeyboard() {
  keyboardVisible.value = false
}

async function updateKeyboardMessage(value) {
  if (
    interactionBlocked.value ||
    isListening.value ||
    interfaceMode.value !== 'written'
  ) return

  message.value = value

  await nextTick()

  const input = messageInput.value

  if (!input || !keyboardVisible.value) return

  input.setSelectionRange(
    caretPosition.value,
    selectionEnd.value
  )
}

// Fermeture automatique du clavier

watch(
  [interfaceMode, interactionBlocked, isListening],
  ([mode, blocked, listening]) => {
    if (
      mode !== 'written' ||
      blocked ||
      listening
    ) {
      closeKeyboard()
    }
  }
)

// Réinitialisation du curseur

watch(message, (value) => {
  if (value === '') {
    caretPosition.value = 0
    selectionEnd.value = 0
  }
})

// =========================================
// Instructions vocales
// =========================================

const voiceStatusText = computed(() => {
  if (qrImage.value) return ''

  if (isWhisperLoading.value) {
    return english.value
      ? 'Loading voice recognition...'
      : 'Chargement de la reconnaissance vocale...'
  }

  if (!isWhisperReady.value) {
    return english.value
      ? 'Voice recognition unavailable'
      : 'Reconnaissance vocale indisponible'
  }

  if (isStartingListening.value) {
    return english.value
      ? 'Activating microphone...'
      : 'Activation du microphone...'
  }

  if (isListening.value) {
    return english.value
      ? 'Tap again when you are finished'
      : 'Appuyez de nouveau lorsque vous avez terminé'
  }

  if (isTranscribing.value) {
    return english.value
      ? 'Transcribing your question...'
      : 'Transcription de votre question...'
  }

  if (interactionBlocked.value) {
    return assistantStatusText.value
  }

  return english.value
    ? 'Tap the microphone to speak'
    : 'Appuyez sur le microphone pour parler'
})

function welcomeMessage() {
  return english.value
    ? 'Hello! I am the virtual assistant of the University of Ottawa. How can I help you?'
    : 'Bonjour ! Je suis l’assistant virtuel de l’Université d’Ottawa. Comment puis-je vous aider ?'
}

const messages = ref([
  {
    role: 'assistant',
    content: welcomeMessage()
  }
])

// =========================================
// Préchargement de Whisper
// =========================================

onMounted(async () => {
  isWhisperLoading.value = true

  try {
    await preloadWhisper()

    isWhisperReady.value = true

    console.log('Whisper est prêt !')
  } catch (error) {
    console.error(
      'Erreur de chargement de Whisper :',
      error
    )
  } finally {
    isWhisperLoading.value = false
  }
})

// =========================================
// Reconnaissance vocale
// =========================================

async function toggleListening() {
  if (interactionBlocked.value) return

  try {
    if (isListening.value) {
      isListening.value = false
      isTranscribing.value = true

      await stopListening()
    } else {
      if (!isSpeechRecognitionSupported()) {
        console.log(
          'Reconnaissance vocale non disponible.'
        )
        return
      }

      if (!isWhisperReady.value) return

      assistantError.value = false
      isStartingListening.value = true

      await startListening({
        language: english.value
          ? 'english'
          : 'french',

        onResult: (transcript) => {
          console.log(
            'Texte reconnu par Whisper :',
            transcript
          )

          isTranscribing.value = false

          if (transcript.trim()) {
            message.value = transcript
            envoyerMessage()
          }
        }
      })

      isListening.value = true
    }
  } catch (error) {
    console.error(
      'Erreur de reconnaissance vocale :',
      error
    )

    assistantError.value = true
    isListening.value = false
  } finally {
    isStartingListening.value = false
    isTranscribing.value = false
  }
}

// =========================================
// Changement de mode sécurisé
// =========================================

function changerMode(mode) {
  if (!['voice', 'written'].includes(mode)) return

  if (interfaceMode.value === mode) return

  if (interactionBlocked.value || isListening.value) return

  interfaceMode.value = mode
}

// =========================================
// Changement de langue sécurisé
// =========================================

function changerLangue(langue) {
  if (!['auto', 'fr', 'en'].includes(langue)) return

  if (interactionBlocked.value || isListening.value) return

  languageMode.value = langue

  if (
    messages.value.length === 1 &&
    messages.value[0].role === 'assistant'
  ) {
    messages.value[0].content = welcomeMessage()
  }
}

// =========================================
// Nettoyage du texte pour Piper
// =========================================

function nettoyerTextePourVoix(text) {
  return text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/_(.*?)_/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/#{1,6}\s/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\bex\.(?=\s|$)/gi, 'exemple')
    .replace(/\betc\.(?=\s|$)/gi, 'et cetera')
    .trim()
}

// =========================================
// Affichage sécurisé du Markdown
// =========================================

function afficherMarkdown(text) {
  const html = marked.parse(text || '')

  return DOMPurify.sanitize(html)
}

// =========================================
// Découpage du texte en phrases
// =========================================

function decouperEnPhrases(text) {
  return text.match(/[^.!?…]+[.!?…]+|[^.!?…]+$/g)
    ?.map(phrase => phrase.trim())
    .filter(phrase => /[\p{L}\p{N}]/u.test(phrase)) || []
}

// =========================================
// Synthèse vocale Piper
// =========================================

async function parler(text) {
  if (isSpeaking.value || isPreparingSpeech.value) return

  isPreparingSpeech.value = true
  isSpeaking.value = false

  try {
    const texteNettoye = nettoyerTextePourVoix(text)
    const phrases = decouperEnPhrases(texteNettoye)

    const speechLanguage = english.value
      ? 'en'
      : 'fr'

    for (const phrase of phrases) {
      isPreparingSpeech.value = true
      isSpeaking.value = false
      subtitle.value = ''

      console.log(
        'Demande de génération vocale avec Piper :',
        phrase
      )

      const response = await fetch(`${API_URL}/tts`, {
        method: 'POST',

        headers: {
          'Content-Type': 'application/json'
        },

        body: JSON.stringify({
          text: phrase,
          language: speechLanguage
        })
      })

      if (!response.ok) {
        throw new Error(
          'Erreur lors de la génération audio.'
        )
      }

      const audioBlob = await response.blob()
      const audioUrl = URL.createObjectURL(audioBlob)
      const audio = new Audio(audioUrl)

      try {
        await new Promise((resolve, reject) => {
          audio.onplaying = () => {
            isPreparingSpeech.value = false
            isSpeaking.value = true
            subtitle.value = phrase
          }

          audio.onwaiting = () => {
            isSpeaking.value = false
            isPreparingSpeech.value = true
          }

          audio.onended = () => {
            isSpeaking.value = false
            isPreparingSpeech.value = true
            subtitle.value = ''

            resolve()
          }

          audio.onerror = () => {
            reject(
              new Error(
                'Erreur pendant la lecture audio.'
              )
            )
          }

          audio.play().catch(reject)
        })
      } finally {
        audio.pause()

        audio.onplaying = null
        audio.onwaiting = null
        audio.onended = null
        audio.onerror = null

        URL.revokeObjectURL(audioUrl)
      }
    }
  } catch (error) {
    assistantError.value = true

    console.error('Erreur Piper :', error)
  } finally {
    isSpeaking.value = false
    isPreparingSpeech.value = false
    subtitle.value = ''
  }
}

// =========================================
// Initialisation de la session
// =========================================

async function initialiserSession() {
  assistantError.value = false
  sessionReady.value = false
  sessionError.value = ''

  try {
    const savedId = localStorage.getItem(STORAGE_KEY)

    const response = await axios.post(
      `${API_URL}/session`,
      {
        conversationId: savedId
      }
    )

    conversationId.value = response.data.conversationId

    localStorage.setItem(
      STORAGE_KEY,
      conversationId.value
    )

    if (response.data.messages.length > 0) {
      messages.value = response.data.messages.map(msg => ({
        role: msg.role,
        content: msg.content,
        sources: msg.sources || []
      }))
    }

    sessionReady.value = true
    sessionError.value = ''
  } catch (error) {
    console.error(
      'Erreur lors de la création de la session :',
      error
    )

    sessionError.value = english.value
      ? 'Unable to start the conversation. Check your connection and try again.'
      : 'Impossible de démarrer la conversation. Vérifiez votre connexion et réessayez.'
  }
}

// =========================================
// Nouvelle conversation
// =========================================

async function nouvelleConversation() {
  if (resetBlocked.value) return

  try {
    sessionReady.value = false
    sessionError.value = ''

    if (conversationId.value) {
      await axios.delete(
        `${API_URL}/session/${conversationId.value}`
      )
    }

    localStorage.removeItem(STORAGE_KEY)

    messages.value = [
      {
        role: 'assistant',
        content: welcomeMessage()
      }
    ]

    message.value = ''
    subtitle.value = ''
    activeVoiceRoute.value = null

    qrImage.value = ''
    qrExpiresAt.value = ''
    qrError.value = ''

    await initialiserSession()
  } catch (error) {
    console.error(
      'Erreur lors de la création d’une nouvelle conversation :',
      error
    )

    sessionError.value = english.value
      ? 'Unable to start a new conversation. Please try again.'
      : 'Impossible de démarrer une nouvelle conversation. Réessayez.'
  }
}

// =========================================
// Initialisation au chargement
// =========================================

onMounted(async () => {
  console.log('Le composant Chat.vue est chargé')

  await initialiserSession()

  console.log(
    'Session prête :',
    sessionReady.value
  )

  console.log(
    'Identifiant de session :',
    conversationId.value
  )
})

// =========================================
// Envoi d'un message
// =========================================

async function envoyerMessage() {
  console.log('envoyerMessage() a été appelée')

  const texte = message.value.trim()

  if (
    !texte ||
    interactionBlocked.value ||
    isListening.value
  ) return

  closeKeyboard()

  messages.value.push({
    role: 'user',
    content: texte
  })

  message.value = ''
  activeVoiceRoute.value = null
  assistantError.value = false
  loading.value = true

  try {
    console.log(
      'Message envoyé au serveur :',
      texte
    )

    const response = await axios.post(
      `${API_URL}/chat`,
      {
        message: texte,
        conversationId: conversationId.value,
        languageMode: languageMode.value
      }
    )

    console.log(
      'Réponse du serveur :',
      response.data
    )

    let routeQrImage = ''

    if (response.data.route?.url) {
      routeQrImage = await QRCode.toDataURL(
        response.data.route.url,
        {
          width: 220,
          margin: 2
        }
      )
    }

    messages.value.push({
      role: 'assistant',
      content: response.data.reply,
      sources: response.data.sources || [],
      route: response.data.route || null,
      routeQrImage
    })

    console.log(
      'Dernier message :',
      messages.value[messages.value.length - 1]
    )

    if (interfaceMode.value === 'voice') {
      if (response.data.route?.url && routeQrImage) {
        activeVoiceRoute.value = {
          url: response.data.route.url,
          qrImage: routeQrImage
        }
      }

      parler(response.data.reply)
    }
  } catch (error) {
    assistantError.value = true

    console.error('Erreur API :', error)

    messages.value.push({
      role: 'assistant',

      content: english.value
        ? 'Unable to contact the server. Please try again.'
        : 'Impossible de contacter le serveur. Veuillez réessayer.'
    })
  } finally {
    loading.value = false

    await nextTick()
  }
}

// =========================================
// Génération du résumé QR
// =========================================

async function creerQr() {
  if (
    !conversationId.value ||
    interactionBlocked.value ||
    isListening.value ||
    messages.value.length <= 1
  ) return

  qrLoading.value = true
  qrError.value = ''

  try {
    const response = await axios.post(
      `${API_URL}/session/${conversationId.value}/qr`,
      {
        languageMode: languageMode.value
      }
    )

    const qrUrl = new URL(response.data.url)

    qrUrl.searchParams.set(
      'lang',
      english.value ? 'en' : 'fr'
    )

    console.log(
      'Lien du résumé :',
      qrUrl.toString()
    )

    const image = await QRCode.toDataURL(
      qrUrl.toString()
    )

    qrImage.value = image
    qrExpiresAt.value = response.data.expiresAt

    localStorage.removeItem(STORAGE_KEY)
  } catch (error) {
    console.error(
      'Erreur lors de la création du QR :',
      error
    )

    qrError.value = english.value
      ? 'Unable to create the QR code. Please try again.'
      : 'Impossible de créer le code QR. Veuillez réessayer.'
  } finally {
    qrLoading.value = false
  }
}

</script>

<template>
  <main
    class="chat-container"
    :class="{
      'voice-mode': interfaceMode === 'voice',
      'written-mode': interfaceMode === 'written',
      'keyboard-open': keyboardVisible,
      'hologram-mode': hologramEnabled
    }"
    :style="hologramStyle"
  >

    <!-- En-tête -->

    <header class="chat-header">

      <h1>
        {{
          english
            ? 'uOttawa Virtual Assistant'
            : 'Assistant virtuel uOttawa'
        }}
      </h1>

      <p class="header-description">
        {{
          english
            ? 'Your guide to the University of Ottawa'
            : 'Votre guide à l’Université d’Ottawa'
        }}
      </p>

      <div
        class="assistant-status"
        :class="`status-${assistantStatus}`"
        role="status"
        aria-live="polite"
      >
        <span
          class="status-dot"
          aria-hidden="true"
        ></span>

        <span>{{ assistantStatusText }}</span>
      </div>

    </header>

    <!-- Zone principale -->

    <div class="main-stage">

      <!-- Commandes latérales gauches -->

      <aside
        class="side-controls left-controls"
        :aria-label="english ? 'Language selection' : 'Sélection de la langue'"
      >

        <button
          type="button"
          class="control-button"
          :class="{ active: languageMode === 'auto' }"
          :aria-pressed="languageMode === 'auto'"
          :aria-label="english ? 'Automatic language' : 'Langue automatique'"
          :disabled="interactionBlocked || isListening"
          @click="changerLangue('auto')"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <ellipse cx="12" cy="12" rx="4" ry="9" />
            <path d="M3 12h18" />
          </svg>

          <span>Auto</span>
        </button>

        <button
          type="button"
          class="control-button language-button"
          :class="{ active: languageMode === 'fr' }"
          :aria-pressed="languageMode === 'fr'"
          aria-label="Français"
          :disabled="interactionBlocked || isListening"
          @click="changerLangue('fr')"
        >
          FR
        </button>

        <button
          type="button"
          class="control-button language-button"
          :class="{ active: languageMode === 'en' }"
          :aria-pressed="languageMode === 'en'"
          aria-label="English"
          :disabled="interactionBlocked || isListening"
          @click="changerLangue('en')"
        >
          EN
        </button>

      </aside>

      <!-- Zone centrale -->

      <div class="central-content">

        <!-- Résumé QR -->

        <section
          v-if="qrImage"
          class="qr-result"
        >

          <h2>
            {{
              english
                ? 'Your summary is ready!'
                : 'Votre résumé est prêt !'
            }}
          </h2>

          <p>
            {{
              english
                ? 'Scan this QR code with your phone.'
                : 'Scannez ce code QR avec votre téléphone.'
            }}
          </p>

          <img
            :src="qrImage"
            :alt="english ? 'Summary QR code' : 'Code QR du résumé'"
          />

          <p class="qr-expiration">
            {{
              english
                ? 'Expires on '
                : 'Expire le '
            }}

            {{
              new Date(qrExpiresAt).toLocaleString(
                english ? 'en-CA' : 'fr-CA'
              )
            }}
          </p>

        </section>

        <!-- Mode vocal -->

        <section
          v-else-if="interfaceMode === 'voice'"
          class="voice-screen"
        >

          <!-- QR code du trajet en mode vocal -->

          <div
            v-if="activeVoiceRoute"
            class="voice-route-card"
          >

            <h2>
              {{
                english
                  ? 'Your directions'
                  : 'Votre itinéraire'
              }}
            </h2>

            <img
              :src="activeVoiceRoute.qrImage"
              :alt="
                english
                  ? 'QR code for your directions'
                  : 'Code QR de votre itinéraire'
              "
              class="voice-route-qr"
            />

            <p>
              {{
                english
                  ? 'Scan this QR code with your phone.'
                  : 'Scannez ce code QR avec votre téléphone.'
              }}
            </p>

            <a
              :href="activeVoiceRoute.url"
              target="_blank"
              rel="noopener noreferrer"
              class="voice-route-link"
            >
              {{
                english
                  ? 'Open in Google Maps'
                  : 'Ouvrir dans Google Maps'
              }}
            </a>

            <button
              type="button"
              class="voice-route-close"
              @click="activeVoiceRoute = null"
            >
              {{
                english
                  ? 'Back to assistant'
                  : 'Retour à l’assistant'
              }}
            </button>

          </div>

          <!-- Mascotte -->

          <Mascot
            v-else
            :assistant-status="assistantStatus"
            :english="english"
          />

        </section>

        <!-- Mode écrit -->

        <section
          v-else
          class="messages"
          role="log"
          aria-live="polite"
        >

          <div
            v-for="(msg, index) in messages"
            :key="index"
            :class="['message', msg.role]"
          >

            <div
              v-if="msg.role === 'assistant'"
              v-html="afficherMarkdown(msg.content)"
            ></div>

            <div v-else>
              {{ msg.content }}
            </div>

            <!-- QR code du trajet -->

            <div
              v-if="msg.route && msg.routeQrImage"
              class="route-card"
            >

              <p>
                <strong>
                  {{
                    english
                      ? 'Walking directions'
                      : 'Itinéraire à pied'
                  }}
                </strong>
              </p>

              <img
                :src="msg.routeQrImage"
                :alt="english ? 'Route QR code' : 'Code QR du trajet'"
                class="route-qr"
              />

              <a
                :href="msg.route.url"
                target="_blank"
                rel="noopener noreferrer"
                class="route-link"
              >
                {{
                  english
                    ? 'Open in Google Maps'
                    : 'Ouvrir dans Google Maps'
                }}
              </a>

              <p class="route-instruction">
                {{
                  english
                    ? 'Scan the QR code with your phone to view the route.'
                    : 'Scannez le QR code avec votre téléphone pour consulter le trajet.'
                }}
              </p>

            </div>

            <!-- Sources officielles -->

            <div
              v-if="msg.role === 'assistant' && msg.sources?.length"
              class="sources"
            >

              <p>
                {{
                  english
                    ? 'Official sources:'
                    : 'Sources officielles :'
                }}
              </p>

              <ul>
                <li
                  v-for="(source, i) in msg.sources"
                  :key="i"
                >
                  <a
                    :href="source.url"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {{ source.name }}
                  </a>
                </li>
              </ul>

            </div>

          </div>

          <p
            v-if="loading"
            class="thinking-message"
          >
            {{
              english
                ? 'The assistant is thinking...'
                : 'L’assistant réfléchit...'
            }}
          </p>

        </section>

      </div>

      <!-- Commandes latérales droites -->

      <aside
        class="side-controls right-controls"
        :aria-label="english ? 'Conversation controls' : 'Commandes de conversation'"
      >

        <!-- Mode vocal -->

        <button
          type="button"
          class="control-button"
          :class="{ active: interfaceMode === 'voice' }"
          :aria-pressed="interfaceMode === 'voice'"
          :aria-label="english ? 'Voice mode' : 'Mode vocal'"
          :disabled="interactionBlocked || isListening"
          @click="changerMode('voice')"
        >

          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <rect x="9" y="3" width="6" height="12" rx="3" />

            <path
              d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3M8 22h8"
            />
          </svg>

          <span>
            {{ english ? 'Voice' : 'Vocal' }}
          </span>

        </button>

        <!-- Mode écrit -->

        <button
          type="button"
          class="control-button"
          :class="{ active: interfaceMode === 'written' }"
          :aria-pressed="interfaceMode === 'written'"
          :aria-label="english ? 'Written mode' : 'Mode écrit'"
          :disabled="interactionBlocked || isListening"
          @click="changerMode('written')"
        >

          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <rect x="2" y="5" width="20" height="14" rx="3" />

            <path
              d="M6 9h1M10 9h1M14 9h1M18 9h1M6 13h1M10 13h1M14 13h1M18 13h1M8 16h8"
            />
          </svg>

          <span>
            {{ english ? 'Text' : 'Écrit' }}
          </span>

        </button>

        <!-- Nouvelle conversation -->

        <button
          type="button"
          class="control-button new-chat-button"
          :aria-label="english ? 'New conversation' : 'Nouvelle conversation'"
          :title="english ? 'New conversation' : 'Nouvelle conversation'"
          :disabled="resetBlocked"
          @click="nouvelleConversation"
        >

          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M20 11a8 8 0 0 0-14.5-4L4 9" />
            <path d="M4 4v5h5" />
            <path d="M4 13a8 8 0 0 0 14.5 4L20 15" />
            <path d="M20 20v-5h-5" />
          </svg>

          <span>
            {{ english ? 'Reset' : 'Repartir' }}
          </span>

        </button>

      </aside>

      <!-- Sous-titres superposés à la mascotte -->

      <section
        v-if="interfaceMode === 'voice' && !qrImage && subtitle"
        class="subtitle-area"
        :class="{ 'route-displayed': activeVoiceRoute }"
        aria-label="Sous-titres / Subtitles"
      >
        <div class="subtitles">
          {{ subtitle }}
        </div>
      </section>

    </div>

    <!-- Commandes vocales -->

    <section
      v-if="interfaceMode === 'voice' && !qrImage"
      class="voice-controls"
    >

      <button
        type="button"
        class="microphone-button"
        :class="{ listening: isListening }"
        :aria-label="
          isListening
            ? (english ? 'Stop recording' : 'Arrêter l’écoute')
            : (english ? 'Start recording' : 'Commencer l’écoute')
        "
        :aria-pressed="isListening"
        :disabled="interactionBlocked || !isWhisperReady"
        @click="toggleListening"
      >

        <svg
          v-if="!isListening"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <rect x="9" y="3" width="6" height="12" rx="3" />

          <path
            d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3M8 22h8"
          />
        </svg>

        <svg
          v-else
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
        >
          <rect x="5" y="5" width="14" height="14" rx="3" />
        </svg>

      </button>

      <p class="voice-status">
        {{ voiceStatusText }}
      </p>

    </section>

    <!-- Saisie écrite -->

    <form
      v-if="!qrImage && interfaceMode === 'written'"
      class="chat-input"
      @submit.prevent="envoyerMessage"
    >

      <input
        ref="messageInput"
        v-model="message"
        type="text"
        inputmode="none"
        autocomplete="off"
        :placeholder="english ? 'Ask your question...' : 'Posez votre question...'"
        :aria-label="english ? 'Your question' : 'Votre question'"
        :disabled="interactionBlocked || isListening"
        @focus="openKeyboard"
        @click="openKeyboard"
        @input="syncKeyboardSelection"
        @select="syncKeyboardSelection"
        @keyup="syncKeyboardSelection"
        @pointerup="syncKeyboardSelection"
      />

      <button
        type="submit"
        class="send-button"
        :disabled="interactionBlocked || isListening"
      >
        {{ english ? 'Send' : 'Envoyer' }}
      </button>

    </form>

    <!-- Clavier tactile -->

    <TouchKeyboard
      v-if="
        keyboardVisible &&
        interfaceMode === 'written' &&
        !interactionBlocked &&
        !isListening
      "
      :model-value="message"
      :english="english"
      v-model:caret-position="caretPosition"
      v-model:selection-end="selectionEnd"
      @update:model-value="updateKeyboardMessage"
      @close="closeKeyboard"
      @submit="envoyerMessage"
    />

    <!-- Erreurs de session -->

    <div
      v-if="sessionError"
      class="session-error-area"
    >

      <p
        class="session-error"
        role="alert"
      >
        {{ sessionError }}
      </p>

      <button
        type="button"
        class="retry-button"
        @click="initialiserSession"
      >
        {{ english ? 'Try again' : 'Réessayer' }}
      </button>

    </div>

    <!-- Résumé QR -->

    <footer
      v-if="!qrImage"
      class="qr-section"
    >

      <button
        type="button"
        class="qr-button"
        :disabled="
          interactionBlocked ||
          isListening ||
          messages.length <= 1
        "
        @click="creerQr"
      >

        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          aria-hidden="true"
        >
          <rect x="3" y="3" width="7" height="7" rx="1" />
          <rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" />

          <path
            d="M14 14h3v3h-3zM21 14v3M14 21h3M21 19v2"
          />
        </svg>

        <span>
          {{
            qrLoading
              ? (
                  english
                    ? 'Creating summary...'
                    : 'Création du résumé...'
                )
              : (
                  english
                    ? 'End and get my QR summary'
                    : 'Terminer et obtenir mon résumé QR'
                )
          }}
        </span>

      </button>

      <p
        v-if="qrError"
        class="qr-error"
        role="alert"
      >
        {{ qrError }}
      </p>

    </footer>

  </main>
</template>

<style>

/* =========================================
   Configuration générale
========================================= */

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  font-family: Arial, sans-serif;
  background: #ffffff;
}

.chat-container {
  --uottawa-garnet: #8f001a;
  --dark-garnet: #650013;

  /* Seul le fond des boutons est transparent */
  --button-background: rgba(143, 0, 26, 0.30);

  --text-color: #252525;
  --control-width: clamp(56px, 8dvh, 86px);
  --control-height: clamp(56px, 7.5dvh, 82px);

  width: min(100vw, 56.25dvh);
  height: 100dvh;

  margin: 0 auto;

  display: flex;
  flex-direction: column;

  position: relative;

  background: #ffffff;
  color: var(--text-color);

  overflow: hidden;
}

.chat-container button,
.chat-container input {
  font-family: inherit;
}

.chat-container button {
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation;
}

.chat-container button:focus-visible,
.chat-container input:focus-visible,
.chat-container a:focus-visible {
  outline: 3px solid var(--dark-garnet);
  outline-offset: 3px;
}


/* =========================================
   En-tête
========================================= */

.chat-header {
  flex-shrink: 0;

  width: 100%;

  padding: 20px 12px 10px;

  background: #ffffff;
  color: var(--uottawa-garnet);

  text-align: center;
}

.chat-header h1 {
  margin: 0;
  color: #8f001a !important;
  font-size: clamp(19px, 2.8dvh, 32px);
  font-weight: 700;
  line-height: 1.2;
}

.header-description {
  margin: 8px 0 0;

  font-size: clamp(12px, 1.65dvh, 18px);
  line-height: 1.4;

  color: #555555;
}


/* =========================================
   Indicateur d'état
========================================= */

.assistant-status {
  display: inline-flex;

  align-items: center;
  justify-content: center;

  gap: 9px;

  margin-top: 10px;
  padding: 8px 14px;

  border-radius: 24px;

  background: #f4f4f4;
  color: #333333;

  font-size: clamp(12px, 1.6dvh, 17px);
  font-weight: 600;
}

.status-dot {
  width: 10px;
  height: 10px;

  border-radius: 50%;

  flex-shrink: 0;
}

.status-ready .status-dot {
  background: #21834b;
}

.status-listening .status-dot {
  background: #8643bf;

  animation: status-pulse 1s infinite;
}

.status-thinking .status-dot {
  background: #b68100;

  animation: status-pulse 1.2s infinite;
}

.status-preparingSpeech .status-dot {
  background: #c65c00;

  animation: status-pulse 1.2s infinite;
}

.status-speaking .status-dot {
  background: #1674b8;

  animation: status-pulse 0.8s infinite;
}

.status-error .status-dot {
  background: #c62828;
}

@keyframes status-pulse {
  0%, 100% {
    opacity: 1;
    transform: scale(1);
  }

  50% {
    opacity: 0.45;
    transform: scale(0.8);
  }
}


/* =========================================
   Zone centrale et commandes latérales
========================================= */

.main-stage {
  flex: 1;

  min-height: 0;

  display: grid;

  grid-template-columns:
    var(--control-width)
    minmax(0, 1fr)
    var(--control-width);

  column-gap: 8px;

  padding: 8px 10px;

  background: #ffffff;
}

.central-content {
  min-width: 0;
  min-height: 0;

  display: flex;
  flex-direction: column;

  overflow: hidden;
}

.side-controls {
  display: flex;
  flex-direction: column;

  align-items: center;
  justify-content: center;

  gap: 12px;

  min-width: 0;

  z-index: 2;
}

.control-button {
  width: 100%;

  min-width: 56px;
  min-height: var(--control-height);

  display: flex;
  flex-direction: column;

  align-items: center;
  justify-content: center;

  gap: 5px;

  padding: 6px 3px;

  border: 2px solid transparent;
  border-radius: 14px;

  background: var(--button-background);
  color: var(--dark-garnet);

  font-size: clamp(11px, 1.5dvh, 16px);
  font-weight: 700;

  cursor: pointer;

  transition:
    border-color 0.2s ease,
    transform 0.2s ease;
}

.control-button svg {
  width: clamp(23px, 3.2dvh, 34px);
  height: clamp(23px, 3.2dvh, 34px);

  flex-shrink: 0;
}

.control-button.active {
  border-color: var(--uottawa-garnet);

  box-shadow:
    inset 0 0 0 1px var(--uottawa-garnet);
}

.control-button:hover:not(:disabled) {
  border-color: var(--uottawa-garnet);

  transform: scale(1.04);
}

.control-button:active:not(:disabled) {
  transform: scale(0.96);
}

.language-button {
  font-size: clamp(19px, 2.8dvh, 30px);
}

.new-chat-button {
  margin-top: 4px;
}


/* =========================================
   Zone de la mascotte
========================================= */

.voice-screen {
  flex: 1;

  min-width: 0;
  min-height: 0;

  display: flex;

  background: #ffffff;
}

.avatar-placeholder {
  flex: 1;

  min-width: 0;
  min-height: 0;

  display: flex;
  flex-direction: column;

  align-items: center;
  justify-content: center;

  text-align: center;

  background: #ffffff;

  color: #777777;

  overflow: hidden;
}

.placeholder-icon {
  width: 70%;
  max-width: 190px;

  max-height: 50%;

  color: #bdbdbd;
}

.avatar-placeholder p {
  margin: 14px 4px 6px;

  font-size: clamp(14px, 2dvh, 22px);
  font-weight: 700;
}

.avatar-placeholder small {
  padding: 0 4px;

  font-size: clamp(11px, 1.5dvh, 16px);
  line-height: 1.4;
}


/* =========================================
   Sous-titres
========================================= */

/* Zone principale servant de référence */

.main-stage {
  position: relative;
  grid-template-rows: minmax(0, 1fr) auto;
}

/* Sous-titres superposés à la mascotte */

.subtitle-area {
  position: absolute;

  bottom: 12px;
  left: 12px;
  right: 12px;

  width: auto;

  display: flex;
  justify-content: center;

  padding: 0;

  background: transparent;

  z-index: 5;

  pointer-events: none;
}

.subtitles {
  width: 100%;
  max-height: 140px;

  padding: 12px 16px;

  border: 1px solid rgba(143, 0, 26, 0.15);
  border-radius: 14px;

  background: rgba(255, 255, 255, 0.65);
  color: #252525;

  font-size: clamp(17px, 2.4dvh, 28px);
  font-weight: 600;
  line-height: 1.45;

  text-align: center;
  overflow-wrap: anywhere;
  overflow-y: auto;

  pointer-events: auto;

  animation: subtitleFade 0.2s ease;
}

/* Exception : ne pas masquer le QR code */

.subtitle-area.route-displayed {
  position: static;

  grid-column: 1 / -1;

  padding: 6px 4px;
}

.subtitle-area.route-displayed .subtitles {
  max-height: 100px;

  background: #f7f7f7;
}

@keyframes subtitleFade {
  from {
    opacity: 0;
    transform: translateY(5px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}


/* =========================================
   Microphone
========================================= */

.voice-controls {
  flex-shrink: 0;

  display: flex;
  flex-direction: column;

  align-items: center;
  justify-content: center;

  gap: 10px;

  padding: 8px 12px 12px;

  background: #ffffff;
}

.microphone-button {
  width: clamp(66px, 9dvh, 100px);
  height: clamp(66px, 9dvh, 100px);

  display: flex;

  align-items: center;
  justify-content: center;

  border: 2px solid var(--uottawa-garnet);
  border-radius: 50%;

  background: var(--button-background);
  color: var(--dark-garnet);

  cursor: pointer;

  transition: transform 0.2s ease;
}

.microphone-button svg {
  width: 46%;
  height: 46%;
}

.microphone-button:hover:not(:disabled) {
  transform: scale(1.06);
}

.microphone-button:active:not(:disabled) {
  transform: scale(0.95);
}

.microphone-button.listening {
  border-color: #c62828;

  background: rgba(198, 40, 40, 0.30);
  color: #a51616;

  animation: microphone-pulse 1.5s infinite;
}

@keyframes microphone-pulse {
  0% {
    box-shadow: 0 0 0 0 #c6282855;
  }

  70% {
    box-shadow: 0 0 0 12px #c6282800;
  }

  100% {
    box-shadow: 0 0 0 0 #c6282800;
  }
}

.voice-status {
  min-height: 2.8em;

  margin: 0;

  display: flex;
  align-items: center;
  justify-content: center;

  font-size: clamp(12px, 1.7dvh, 18px);
  line-height: 1.4;

  color: #444444;

  text-align: center;
}


/* =========================================
   Mode écrit
========================================= */

.written-mode .main-stage {
  grid-template-columns:
    var(--control-width)
    minmax(0, 1fr)
    var(--control-width);
}

.messages {
  flex: 1;

  min-height: 0;
  min-width: 0;

  padding: 8px 2px;

  overflow-y: auto;

  scrollbar-width: thin;
}

.message {
  width: fit-content;

  max-width: 95%;

  margin-bottom: 12px;
  padding: 12px;

  border-radius: 14px;

  font-size: clamp(14px, 1.9dvh, 20px);
  line-height: 1.5;

  overflow-wrap: anywhere;
}

.message.assistant {
  background: #f0f0f0;
  color: #252525;
}

.message.user {
  margin-left: auto;

  background: var(--uottawa-garnet);
  color: #ffffff;
}

.message p:first-child {
  margin-top: 0;
}

.message p:last-child {
  margin-bottom: 0;
}

.message ul,
.message ol {
  padding-left: 20px;
}

.message a {
  color: var(--dark-garnet);
  text-decoration: underline;
}

.message pre {
  max-width: 100%;
  overflow-x: auto;
}

.thinking-message {
  padding: 8px;

  font-size: 14px;
  color: #666666;
}


/* =========================================
   Saisie écrite
========================================= */

.chat-input {
  flex-shrink: 0;

  display: flex;

  gap: 10px;

  padding: 12px;

  border-top: 1px solid #eeeeee;

  background: #ffffff;
}

.chat-input input {
  flex: 1;

  min-width: 0;
  min-height: 56px;

  padding: 12px;

  border: 1px solid #bdbdbd;
  border-radius: 12px;

  background: #ffffff;

  color: #252525;
  font-size: 16px;
}

.send-button {
  min-height: 56px;

  padding: 10px 14px;

  border: 1px solid var(--uottawa-garnet);
  border-radius: 12px;

  background: var(--button-background);
  color: var(--dark-garnet);

  font-size: 15px;
  font-weight: 700;

  cursor: pointer;
}


/* =========================================
   Sources officielles
========================================= */

.sources {
  margin-top: 14px;
  padding-top: 10px;

  border-top: 1px solid #cccccc;

  font-size: 13px;
}

.sources p {
  margin: 0 0 6px;

  font-weight: bold;
}

.sources ul {
  margin: 0;
  padding-left: 18px;
}

.sources a {
  color: var(--uottawa-garnet);
  text-decoration: underline;
}


/* =========================================
   QR code du trajet
========================================= */

.route-card {
  margin-top: 14px;
  padding: 10px;

  border: 1px solid #dddddd;
  border-radius: 12px;

  background: #ffffff;

  text-align: center;
}

.route-qr {
  display: block;

  width: 100%;
  max-width: 220px;

  height: auto;

  margin: 12px auto;
}

.route-link {
  display: block;

  color: var(--uottawa-garnet);

  font-weight: 700;
  text-decoration: underline;
}

.route-instruction {
  font-size: 13px;
  line-height: 1.4;
}


/* =========================================
   Bouton du résumé QR
========================================= */

.qr-section {
  flex-shrink: 0;

  display: flex;
  flex-direction: column;

  align-items: center;

  padding: 8px 14px 18px;

  background: #ffffff;
}

.qr-button {
  width: 100%;
  max-width: 420px;

  min-height: 56px;

  display: flex;

  align-items: center;
  justify-content: center;

  gap: 10px;

  padding: 10px 14px;

  border: 1px solid var(--uottawa-garnet);
  border-radius: 14px;

  background: var(--button-background);
  color: var(--dark-garnet);

  font-size: clamp(13px, 1.8dvh, 19px);
  font-weight: 700;

  cursor: pointer;
}

.qr-button svg {
  width: 24px;
  height: 24px;

  flex-shrink: 0;
}

.qr-button:hover:not(:disabled),
.send-button:hover:not(:disabled),
.retry-button:hover:not(:disabled) {
  box-shadow:
    inset 0 0 0 1px var(--uottawa-garnet);
}

.qr-error {
  margin: 8px 0 0;

  color: #a00000;

  font-size: 14px;

  text-align: center;
}


/* =========================================
   Affichage du résumé QR
========================================= */

.qr-result {
  flex: 1;

  min-height: 0;

  display: flex;
  flex-direction: column;

  align-items: center;
  justify-content: center;

  padding: 10px 2px;

  text-align: center;

  overflow-y: auto;
}

.qr-result h2 {
  margin: 0 0 12px;

  color: var(--uottawa-garnet);

  font-size: clamp(18px, 2.6dvh, 28px);
}

.qr-result p {
  font-size: clamp(13px, 1.8dvh, 18px);
  line-height: 1.4;
}

.qr-result img {
  display: block;

  width: 100%;
  max-width: 260px;

  height: auto;

  margin: 16px auto;
}

.qr-expiration {
  color: #555555;
}


/* =========================================
   Erreurs de session
========================================= */

.session-error-area {
  flex-shrink: 0;

  padding: 8px 16px;

  text-align: center;
}

.session-error {
  margin: 0 0 10px;

  color: #a00000;

  font-size: 14px;
  line-height: 1.4;
}

.retry-button {
  min-height: 56px;

  padding: 10px 20px;

  border: 1px solid var(--uottawa-garnet);
  border-radius: 12px;

  background: var(--button-background);
  color: var(--dark-garnet);

  font-weight: 700;

  cursor: pointer;
}


/* =========================================
   Commandes désactivées
========================================= */

.chat-container button:disabled {
  background: #eeeeee;
  color: #777777;

  border-color: #dddddd;

  opacity: 1;

  cursor: not-allowed;

  animation: none;
  transform: none;
  box-shadow: none;
}

.chat-container .control-button.active:disabled {
  border-color: #999999;

  box-shadow:
    inset 0 0 0 1px #999999;
}

.chat-container input:disabled {
  background: #f5f5f5;
  color: #777777;
}


/* =========================================
   Écrans étroits
========================================= */

@media (max-width: 380px) {
  .chat-container {
    --control-width: 56px;
  }

  .main-stage {
    column-gap: 5px;
    padding-left: 6px;
    padding-right: 6px;
  }

  .side-controls {
    gap: 10px;
  }

  .chat-header {
    padding-top: 12px;
  }

  .message {
    padding: 9px;
    max-width: 100%;
  }
}


/* =========================================
   Écrans de faible hauteur
========================================= */

@media (max-height: 650px) {
  .chat-container {
    overflow-y: auto;
  }

  .main-stage {
    min-height: 220px;
  }

  .chat-header {
    padding-top: 10px;
  }

  .qr-section {
    padding-bottom: 10px;
  }
}


/* =========================================
   Accessibilité : réduction des animations
========================================= */

@media (prefers-reduced-motion: reduce) {
  .chat-container *,
  .chat-container *::before,
  .chat-container *::after {
    animation: none !important;
    transition: none !important;
  }
}


/* =========================================
   QR code du trajet en mode vocal
========================================= */

.voice-route-card {
  flex: 1;

  min-width: 0;
  min-height: 0;

  display: flex;
  flex-direction: column;

  align-items: center;

  gap: 10px;

  margin: auto 0;
  padding: 14px 8px;

  border: 1px solid #dddddd;
  border-radius: 14px;

  background: #ffffff;
  color: #252525;

  text-align: center;

  overflow-y: auto;
}

.voice-route-card h2 {
  margin: 0;

  color: var(--uottawa-garnet);

  font-size: clamp(17px, 2.5dvh, 26px);
  line-height: 1.3;
}

.voice-route-qr {
  display: block;

  width: 100%;
  max-width: 260px;

  height: auto;

  flex-shrink: 0;

  margin: 4px auto;
}

.voice-route-card p {
  margin: 0;

  font-size: clamp(13px, 1.8dvh, 18px);
  line-height: 1.4;
}

.voice-route-link {
  display: flex;

  align-items: center;
  justify-content: center;

  min-height: 44px;

  color: var(--uottawa-garnet);

  font-size: clamp(12px, 1.6dvh, 16px);
  font-weight: 700;

  text-decoration: underline;
}

.voice-route-close {
  width: 100%;

  min-height: 56px;

  flex-shrink: 0;

  padding: 10px;

  border: 1px solid var(--uottawa-garnet);
  border-radius: 12px;

  background: var(--button-background);
  color: var(--dark-garnet);

  font-size: clamp(12px, 1.7dvh, 17px);
  font-weight: 700;

  cursor: pointer;
}

.voice-route-close:hover {
  box-shadow:
    inset 0 0 0 1px var(--uottawa-garnet);
}


/* =========================================
   Superposition de la mascotte
========================================= */

.voice-mode .central-content:has(.mascot-container) {
  grid-column: 1 / -1;
  grid-row: 1;

  position: relative;
  z-index: 1;

  margin-top: -65px;
  margin-bottom: -125px;
}

.voice-mode .left-controls {
  grid-column: 1;
  grid-row: 1;
  z-index: 2;
}

.voice-mode .right-controls {
  grid-column: 3;
  grid-row: 1;
  z-index: 2;
}

.voice-mode .voice-screen:has(.mascot-container) {
  width: 100%;
  min-width: 0;
  overflow: hidden;
}

.voice-mode .chat-header,
.voice-mode .voice-controls {
  position: relative;
  z-index: 2;
  background: transparent;
}

.voice-mode .assistant-status {
  background: rgba(244, 244, 244, 0.30);
}


/* =========================================
   Adaptation au clavier tactile
========================================= */

.written-mode.keyboard-open .qr-section {
  display: none;
}

.written-mode.keyboard-open .chat-input .send-button {
  display: none;
}

.written-mode.keyboard-open .chat-input {
  padding: 6px 10px;
  border-top: 1px solid #eeeeee;
}

.written-mode.keyboard-open .chat-input input {
  width: 100%;
}

.written-mode.keyboard-open .touch-keyboard {
  margin-top: 0;
}

.written-mode.keyboard-open .main-stage {
  min-height: 0;
}

/* Adaptation aux petits écrans */

@media (max-height: 650px) {
  .written-mode.keyboard-open .side-controls {
    gap: 6px;
  }

  .written-mode.keyboard-open .control-button {
    min-height: 44px;
  }

  .written-mode.keyboard-open .header-description {
    display: none;
  }

  .written-mode.keyboard-open .chat-header {
    padding: 8px;
  }
}


/* =========================================
   Compensation holographique
========================================= */

/*
  Mode normal :
  - Interface au format 9:16.
  - Aucune transformation horizontale.

  Mode holographique :
  - Pré-déformation horizontale de l'interface.
  - Coefficient ajustable avec le clavier.
  - Compensation théorique initiale : 3.160493827.
  - Limitation de la largeur pour éviter
    le dépassement de l'écran.
*/

.chat-container.hologram-mode {
  width: min(
    56.25dvh,
    var(--hologram-max-width, 100vw)
  );

  height: 100dvh;

  margin: 0 auto;

  transform: scaleX(
    var(--hologram-scale, 1)
  );

  transform-origin: center center;
}

/*
  Empêche l'apparition d'une barre
  de défilement horizontale.
*/

body:has(.chat-container.hologram-mode) {
  overflow-x: hidden;
}

</style>