
<script setup>
import { ref, computed } from 'vue'

const sourceWidth = ref(1920)
const sourceHeight = ref(1080)

const targetWidth = ref(2160)
const targetHeight = ref(3840)

const correctionEnabled = ref(true)
const correctionFactor = ref(3.160493827)

const compression = computed(() => {
  return (
    (targetWidth.value / targetHeight.value) /
    (sourceWidth.value / sourceHeight.value)
  )
})

const theoreticalCorrection = computed(() => {
  return 1 / compression.value
})

const finalScale = computed(() => {
  return compression.value *
    (correctionEnabled.value ? correctionFactor.value : 1)
})

function resetCorrection() {
  correctionFactor.value = theoreticalCorrection.value
}
</script>

<template>
  <main class="calibration">

    <h1>Calibration holographique</h1>

    <section class="settings">

      <div>
        <h3>Résolution source</h3>

        <input v-model.number="sourceWidth"
               type="number" min="1" />

        ×

        <input v-model.number="sourceHeight"
               type="number" min="1" />
      </div>

      <div>
        <h3>Résolution de la borne</h3>

        <input v-model.number="targetWidth"
               type="number" min="1" />

        ×

        <input v-model.number="targetHeight"
               type="number" min="1" />
      </div>

      <div>
        <label>
          <input type="checkbox"
                 v-model="correctionEnabled" />

          Activer la correction
        </label>

        <p>
          Coefficient : {{ correctionFactor.toFixed(4) }}
        </p>

        <input type="range"
               min="0.5"
               max="5"
               step="0.0001"
               v-model.number="correctionFactor" />

        <button @click="resetCorrection">
          Correction théorique
        </button>
      </div>

    </section>

    <section class="previews">

      <div v-for="preview in [
        { name: 'Image souhaitée', scale: 1 },
        { name: 'Sans correction', scale: compression },
        { name: 'Avec correction', scale: finalScale }
      ]" :key="preview.name">

        <h3>{{ preview.name }}</h3>

        <div class="screen"
             :style="{
               aspectRatio: `${targetWidth} / ${targetHeight}`
             }">

          <div class="test-pattern"
               :style="{
                 transform: `scaleX(${preview.scale})`
               }">

            <div class="circle"></div>

            <div class="square"></div>

            <h2>uOttawa</h2>

            <p>Chatbot holographique</p>

          </div>

        </div>

      </div>

    </section>

    <section class="results">

      <p>
        Compression relative :
        {{ (compression * 100).toFixed(2) }} %
      </p>

      <p>
        Correction théorique :
        ×{{ theoreticalCorrection.toFixed(4) }}
      </p>

      <p>
        Proportion finale :
        {{ (finalScale * 100).toFixed(2) }} %
      </p>

    </section>

  </main>
</template>

<style scoped>
.calibration {
  min-height: 100vh;
  padding: 24px;
  background: #0f172a;
  color: white;
  font-family: Arial, sans-serif;
}

.settings {
  display: flex;
  flex-wrap: wrap;
  gap: 24px;
  padding: 20px;
  background: #1e293b;
  border-radius: 12px;
}

input[type="number"] {
  width: 90px;
  padding: 8px;
}

input[type="range"] {
  display: block;
  width: 220px;
  margin-bottom: 12px;
}

button {
  padding: 10px;
  cursor: pointer;
}

.previews {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 30px;
  margin-top: 30px;
  text-align: center;
}

.screen {
  width: 225px;
  overflow: hidden;
  border: 2px solid #64748b;
  background-color: #020617;
  background-image:
    linear-gradient(#334155 1px, transparent 1px),
    linear-gradient(90deg, #334155 1px, transparent 1px);
  background-size: 25px 25px;
}

.test-pattern {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 24px;
  transform-origin: center;
}

.circle,
.square {
  width: 100px;
  height: 100px;
  border: 3px solid #38bdf8;
  box-sizing: border-box;
  background: rgba(56, 189, 248, 0.1);
}

.circle {
  border-radius: 50%;
}

.test-pattern h2,
.test-pattern p {
  margin: 0;
}

.results {
  margin-top: 30px;
  padding: 20px;
  background: #1e293b;
  border-radius: 12px;
}
</style>
