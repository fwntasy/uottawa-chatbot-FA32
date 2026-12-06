<script setup>
import { ref, computed, onMounted } from 'vue'
import axios from 'axios'
import { marked } from 'marked'
import DOMPurify from 'dompurify'

const API_URL = `http://${window.location.hostname}:3000/api`
const languageMode = new URLSearchParams(window.location.search).get('lang') === 'en' ? 'en' : 'fr'
const token = window.location.pathname.split('/').filter(Boolean).pop()

const previewReady = ref(false)
const verifying = ref(true)
const loading = ref(false)
const summary = ref('')
const error = ref('')
const expiresAt = ref('')
const feedbackCategory = ref('information')
const feedbackDescription = ref('')
const feedbackLoading = ref(false)
const feedbackSent = ref(false)
const feedbackError = ref('')

const isEnglish = computed(() => languageMode === 'en')
const renderedSummary = computed(() => DOMPurify.sanitize(marked.parse(summary.value || '')))
const expirationText = computed(() => {
  if (!expiresAt.value) return ''
  const date = new Date(expiresAt.value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(isEnglish.value ? 'en-CA' : 'fr-CA')
})


async function envoyerSignalement() {
  if (feedbackLoading.value || feedbackSent.value || !summary.value) return

  feedbackError.value = ''
  const description = feedbackDescription.value.trim()

  if (description.length < 10 || description.length > 2000) {
    feedbackError.value = isEnglish.value
      ? 'Please enter between 10 and 2000 characters.'
      : 'Veuillez saisir entre 10 et 2000 caractères.'
    return
  }

  feedbackLoading.value = true

  try {
    await axios.post(`${API_URL}/feedback`, {
      category: feedbackCategory.value,
      description,
      language: languageMode
    })

    feedbackSent.value = true
    feedbackDescription.value = ''
  } catch (err) {
    feedbackError.value = err.response?.status === 429
      ? (isEnglish.value
          ? 'Too many submissions. Please try again later.'
          : 'Trop de signalements. Veuillez réessayer plus tard.')
      : (isEnglish.value
          ? 'Unable to send feedback. Please try again.'
          : 'Impossible d’envoyer le signalement. Veuillez réessayer.')
  } finally {
    feedbackLoading.value = false
  }
}


async function verifierQr() {
  verifying.value = true
  error.value = ''
  try {
    const response = await axios.get(`${API_URL}/qr/${encodeURIComponent(token)}`, {
      params: { lang: languageMode }
    })
    expiresAt.value = response.data.expiresAt || ''
    previewReady.value = true
  } catch {
    error.value = isEnglish.value
      ? 'This QR code is invalid or has expired.'
      : 'Ce code QR est invalide ou expiré.'
  } finally {
    verifying.value = false
  }
}

async function consulterResume() {
  if (loading.value || !previewReady.value) return
  loading.value = true
  error.value = ''
  try {
    const response = await axios.post(
      `${API_URL}/qr/${encodeURIComponent(token)}/consume`,
      { languageMode }
    )
    summary.value = response.data.summary || ''
    previewReady.value = false
  } catch {
    error.value = isEnglish.value
      ? 'Unable to view the summary. The QR code may have expired or already been used.'
      : 'Impossible de consulter le résumé. Le code QR est peut-être expiré ou déjà utilisé.'
  } finally {
    loading.value = false
  }
}

onMounted(verifierQr)
</script>

<template>
  <main class="resume-container">
    <header class="resume-header">
      <div class="header-title">
        <h1>{{ isEnglish ? 'uOttawa Virtual Assistant' : 'Assistant virtuel uOttawa' }}</h1>
        <p>{{ isEnglish ? 'Your conversation summary' : 'Résumé de votre conversation' }}</p>
      </div>
      <div class="header-pill">{{ isEnglish ? 'Summary' : 'Résumé' }}</div>
    </header>

    <div class="resume-scroll">
      <section v-if="verifying" class="state-panel" role="status">
        <div class="state-icon">⌛</div>
        <h2>{{ isEnglish ? 'Checking your QR code' : 'Vérification de votre code QR' }}</h2>
        <p>{{ isEnglish ? 'Please wait a moment.' : 'Veuillez patienter un instant.' }}</p>
      </section>

      <section v-else-if="error" class="state-panel" role="alert">
        <div class="state-icon">⚠️</div>
        <h2>{{ isEnglish ? 'Unable to open summary' : 'Impossible d’ouvrir le résumé' }}</h2>
        <p class="error-text">{{ error }}</p>
        <p v-if="summary" class="muted">{{ isEnglish ? 'Your previously loaded summary remains below.' : 'Votre résumé déjà chargé reste disponible ci-dessous.' }}</p>
      </section>

      <section v-if="previewReady && !summary && !verifying" class="content-card intro-card">
        <div class="section-eyebrow">{{ isEnglish ? 'PRIVATE SUMMARY' : 'RÉSUMÉ PRIVÉ' }}</div>
        <h2>{{ isEnglish ? 'Your summary is ready' : 'Votre résumé est prêt' }}</h2>
        <p>{{ isEnglish
          ? 'You are about to view the summary of your conversation with the University of Ottawa virtual assistant.'
          : 'Vous êtes sur le point de consulter le résumé de votre conversation avec l’assistant virtuel de l’Université d’Ottawa.' }}</p>
        <p class="muted">{{ isEnglish
          ? 'This QR code can only be used once. Open your summary when you are ready to read it.'
          : 'Ce code QR est à usage unique. Ouvrez votre résumé lorsque vous êtes prêt à le consulter.' }}</p>
        <p v-if="expirationText" class="expiration">{{ isEnglish ? 'Expires:' : 'Expiration :' }} {{ expirationText }}</p>
        <button class="primary-button" type="button" :disabled="loading" @click="consulterResume">
          {{ loading ? (isEnglish ? 'Loading…' : 'Chargement…') : (isEnglish ? 'View my summary' : 'Consulter mon résumé') }}
        </button>
      </section>

      <template v-if="summary">
        <section class="content-card">
          <div class="section-eyebrow">{{ isEnglish ? 'YOUR CONVERSATION' : 'VOTRE CONVERSATION' }}</div>
          <h2>{{ isEnglish ? 'Questions and answers' : 'Questions et réponses' }}</h2>
          <div class="summary-content" v-html="renderedSummary"></div>
        </section>

        <section class="privacy-notice">
          <span aria-hidden="true">🔒</span>
          <p>{{ isEnglish
            ? 'Your summary has been viewed. The conversation data has been deleted from our application.'
            : 'Votre résumé a été consulté. Les données de cette conversation ont été supprimées de notre application.' }}</p>
        </section>

        
<section class="content-card feedback-card">
  <div class="section-eyebrow">
    {{ isEnglish ? 'HELP US IMPROVE' : 'AIDEZ-NOUS À NOUS AMÉLIORER' }}
  </div>

  <h2>{{ isEnglish ? 'Report a problem' : 'Signaler un problème' }}</h2>

  <p>
    {{ isEnglish
      ? 'Was something incorrect or unclear? Tell us what happened.'
      : 'Une information était incorrecte ou peu claire ? Décrivez-nous ce qui s’est passé.' }}
  </p>

  <div v-if="feedbackSent" class="feedback-success" role="status">
    {{ isEnglish
      ? 'Thank you! Your feedback has been recorded.'
      : 'Merci ! Votre signalement a été enregistré.' }}
  </div>

  <form v-else @submit.prevent="envoyerSignalement">
    <label for="feedback-category">
      {{ isEnglish ? 'Type of feedback' : 'Type de signalement' }}
    </label>

    <select
      id="feedback-category"
      v-model="feedbackCategory"
      :disabled="feedbackLoading"
    >
      <option value="information">
        {{ isEnglish ? 'Incorrect information' : 'Information incorrecte' }}
      </option>
      <option value="navigation">
        {{ isEnglish ? 'Navigation problem' : 'Problème de navigation' }}
      </option>
      <option value="technical">
        {{ isEnglish ? 'Technical problem' : 'Problème technique' }}
      </option>
      <option value="other">
        {{ isEnglish ? 'Other suggestion' : 'Autre suggestion' }}
      </option>
    </select>

    <label for="feedback-description">
      {{ isEnglish ? 'Description' : 'Description' }}
    </label>

    <textarea
      id="feedback-description"
      v-model="feedbackDescription"
      rows="4"
      minlength="10"
      maxlength="2000"
      required
      :disabled="feedbackLoading"
      :placeholder="isEnglish
        ? 'Describe the issue…'
        : 'Décrivez le problème…'"
    ></textarea>

    <button
      class="primary-button"
      type="submit"
      :disabled="feedbackLoading"
    >
      {{ feedbackLoading
        ? (isEnglish ? 'Sending…' : 'Envoi…')
        : (isEnglish ? 'Submit feedback' : 'Envoyer le signalement') }}
    </button>

    <p v-if="feedbackError" class="error-text" role="alert">
      {{ feedbackError }}
    </p>

    <p class="form-note">
      {{ isEnglish
        ? 'Please do not include personal information. Your comment is stored separately from your conversation.'
        : 'N’incluez pas de renseignements personnels. Votre commentaire est conservé séparément de votre conversation.' }}
    </p>
  </form>
</section>

      </template>
    </div>

    <footer class="resume-footer">
      {{ isEnglish ? 'University of Ottawa • Virtual Assistant' : 'Université d’Ottawa • Assistant virtuel' }}
    </footer>
  </main>
</template>

<style scoped>
.resume-container { width: min(100vw, 56.25dvh); height: 100dvh; min-height: 0; margin: 0 auto; display: flex; flex-direction: column; background: white; box-shadow: 0 4px 20px #00000015; font-family: Arial, sans-serif; color: #252525; }
.resume-header { flex-shrink: 0; background: #8f001a; color: white; padding: 24px 16px 20px; display: flex; flex-direction: column; align-items: center; gap: 12px; text-align: center; }
.header-title h1 { margin: 0; font-size: 24px; line-height: 1.25; }
.header-title p { margin: 8px 0 0; font-size: 14px; line-height: 1.4; }
.header-pill { border: 1px solid #ffffff9c; border-radius: 24px; padding: 7px 20px; font-size: 13px; font-weight: bold; }
.resume-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 22px 18px 28px; background: #f8f8f8; }
.content-card { padding: 22px 18px; margin-bottom: 18px; border: 1px solid #e8e8e8; border-radius: 14px; background: white; box-shadow: 0 2px 10px #00000008; }
.section-eyebrow { margin-bottom: 8px; font-size: 11px; font-weight: bold; letter-spacing: 1px; color: #8f001a; }
h2 { margin: 0 0 14px; color: #8f001a; font-size: 20px; line-height: 1.3; }
p { line-height: 1.6; }
.content-card > p { margin: 0 0 14px; font-size: 14px; }
.muted, .expiration { color: #666; font-size: 13px; }
.primary-button { width: 100%; min-height: 46px; margin-top: 12px; padding: 12px 16px; border: 0; border-radius: 8px; background: #8f001a; color: white; font-size: 15px; font-weight: bold; cursor: pointer; }
.primary-button:not(:disabled):hover { background: #6f0014; }
.primary-button:disabled { opacity: .55; cursor: not-allowed; }
.state-panel { padding: 30px 18px; text-align: center; }
.state-icon { font-size: 36px; margin-bottom: 12px; }
.state-panel p { color: #666; font-size: 14px; }
.error-text { color: #b00020 !important; }
.summary-content { font-size: 14px; line-height: 1.75; overflow-wrap: anywhere; }
.summary-content :deep(h1), .summary-content :deep(h2), .summary-content :deep(h3) { color: #8f001a; margin: 20px 0 10px; }
.summary-content :deep(h1) { font-size: 21px; }
.summary-content :deep(h2) { font-size: 18px; }
.summary-content :deep(h3) { font-size: 16px; }
.summary-content :deep(p) { margin: 0 0 12px; }
.summary-content :deep(ul), .summary-content :deep(ol) { padding-left: 22px; }
.summary-content :deep(a) { color: #8f001a; overflow-wrap: anywhere; }
.summary-content :deep(pre) { overflow-x: auto; padding: 10px; background: #f5f5f5; border-radius: 8px; }
.privacy-notice { display: flex; align-items: flex-start; gap: 10px; padding: 13px; margin-bottom: 18px; border-radius: 10px; background: #eee; }
.privacy-notice p { margin: 0; font-size: 12px; color: #555; }
.feedback-card form { display: flex; flex-direction: column; gap: 9px; }
.feedback-card label { font-size: 13px; font-weight: bold; }
.feedback-card select, .feedback-card textarea { width: 100%; padding: 11px 12px; border: 1px solid #ccc; border-radius: 8px; font: inherit; font-size: 14px; background: #fff; }
.feedback-card select:disabled, .feedback-card textarea:disabled { background: #f4f4f4; color: #777; }
.form-note { margin: 0; font-size: 12px; color: #666; }
.resume-footer { flex-shrink: 0; padding: 14px; border-top: 1px solid #ddd; background: white; color: #777; text-align: center; font-size: 12px; }
@media (max-width: 480px) { .resume-scroll { padding: 16px 12px 22px; } .content-card { padding: 18px 14px; } .header-title h1 { font-size: 22px; } }
.feedback-success {
  padding: 14px;
  border-radius: 8px;
  background: #edf6ee;
  color: #185d2b;
  font-size: 14px;
}
</style>
