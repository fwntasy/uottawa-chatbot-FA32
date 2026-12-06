
<template>
  <div
    class="touch-keyboard"
    @pointerdown.prevent
    @contextmenu.prevent
  >
    <div class="keyboard-header">
      <span>{{ english ? 'Keyboard' : 'Clavier tactile' }}</span>

      <button
        type="button"
        class="keyboard-close"
        :aria-label="english ? 'Hide keyboard' : 'Masquer le clavier'"
        @click="closeKeyboard"
      >
        ⌄
      </button>
    </div>

    <div
      v-for="(row, rowIndex) in activeLayout"
      :key="rowIndex"
      class="keyboard-row"
      :class="'keyboard-row-' + rowIndex"
    >
      <button
        v-for="key in row"
        :key="key"
        type="button"
        class="keyboard-key"
        :class="getKeyClass(key)"
        :aria-label="getKeyLabel(key)"
        @pointerdown.prevent="handlePointerDown($event, key)"
        @pointerup.prevent="handlePointerUp(key)"
        @pointercancel="cancelPress"
        @lostpointercapture="cancelPress"
        @click="handleAccessibleClick($event, key)"
      >
        {{ getKeyLabel(key) }}
      </button>
    </div>

    <div
      v-if="accentMenu"
      class="accent-overlay"
      @pointerdown.self="closeAccents"
    >
      <div
        class="accent-popup"
        :style="{
          left: accentMenu.left + 'px',
          top: accentMenu.top + 'px'
        }"
      >
        <button
          v-for="character in accentMenu.characters"
          :key="character"
          type="button"
          class="accent-key"
          @click.stop="selectAccent(character)"
        >
          {{ character }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import {
  ref,
  computed,
  onBeforeUnmount
} from 'vue'

const props = defineProps({
  modelValue: {
    type: String,
    default: ''
  },

  english: {
    type: Boolean,
    default: false
  },

  caretPosition: {
    type: Number,
    default: null
  },

  selectionEnd: {
    type: Number,
    default: null
  }
})

const emit = defineEmits([
  'update:modelValue',
  'update:caretPosition',
  'update:selectionEnd',
  'close',
  'submit'
])

const shift = ref(false)
const capsLock = ref(false)
const symbols = ref(false)
const extraSymbols = ref(false)
const accentMenu = ref(null)

let pressTimer = null
let repeatTimer = null
let longPressTriggered = false
let pressedKey = null
let lastShiftPress = 0
let repeatValue = null
let repeatPosition = null

const LONG_PRESS_DELAY = 450
const DELETE_REPEAT_DELAY = 75
const DOUBLE_SHIFT_DELAY = 300

// Disposition principale QWERTY

const lettersLayout = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],

  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],

  ['{shift}', 'z', 'x', 'c', 'v', 'b', 'n', 'm', '{bksp}'],

  ['{symbols}', ',', '{space}', '.', '{enter}']
]

// Chiffres et symboles

const symbolsLayout = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],

  ['@', '#', '$', '%', '&', '-', '+', '(', ')'],

  ['{extra}', '*', '"', "'", ':', ';', '/', '?', '{bksp}'],

  ['{letters}', ',', '{space}', '.', '{enter}']
]

// Symboles supplémentaires

const extraSymbolsLayout = [
  ['~', '`', '|', '•', '√', 'π', '÷', '×', '¶', '∆'],

  ['£', '€', '¥', '^', '°', '=', '{', '}', '\\'],

  ['{extra}', '_', '<', '>', '[', ']', '!', '?', '{bksp}'],

  ['{letters}', ',', '{space}', '.', '{enter}']
]

// Caractères accessibles par appui prolongé

const accents = {
  a: ['a', 'à', 'â', 'ä', 'á', 'æ', 'ã', 'å'],
  e: ['e', 'é', 'è', 'ê', 'ë'],
  i: ['i', 'î', 'ï', 'í', 'ì'],
  o: ['o', 'ô', 'ö', 'œ', 'ó', 'ò', 'õ'],
  u: ['u', 'ù', 'û', 'ü', 'ú'],
  c: ['c', 'ç'],
  y: ['y', 'ÿ'],
  n: ['n', 'ñ'],
  s: ['s', 'ß']
}

const activeLayout = computed(() => {
  if (!symbols.value) {
    return lettersLayout
  }

  return extraSymbols.value
    ? extraSymbolsLayout
    : symbolsLayout
})

function getKeyLabel(key) {
  switch (key) {
    case '{shift}':
      return capsLock.value ? '⇪' : '⇧'

    case '{bksp}':
      return '⌫'

    case '{space}':
      return props.english ? 'space' : 'espace'

    case '{enter}':
      return props.english ? 'Send' : 'Envoyer'

    case '{symbols}':
      return '123'

    case '{letters}':
      return 'ABC'

    case '{extra}':
      return extraSymbols.value ? '123' : '#+='

    default:
      return shift.value || capsLock.value
        ? key.toUpperCase()
        : key
  }
}

function getKeyClass(key) {
  return {
    'special-key': key.startsWith('{'),
    'shift-key': key === '{shift}',
    'shift-active':
      key === '{shift}' &&
      (shift.value || capsLock.value),
    'delete-key': key === '{bksp}',
    'space-key': key === '{space}',
    'send-key': key === '{enter}',
    'layout-key': [
      '{symbols}',
      '{letters}',
      '{extra}'
    ].includes(key)
  }
}

// Gestion de la position du curseur

function getSelection() {
  const length = props.modelValue.length

  const start = Math.max(
    0,
    Math.min(props.caretPosition ?? length, length)
  )

  const end = Math.max(
    start,
    Math.min(props.selectionEnd ?? start, length)
  )

  return { start, end }
}

function updateText(value, position) {
  emit('update:modelValue', value)
  emit('update:caretPosition', position)
  emit('update:selectionEnd', position)
}

function insertCharacter(character) {
  const { start, end } = getSelection()

  const value =
    props.modelValue.slice(0, start) +
    character +
    props.modelValue.slice(end)

  updateText(value, start + character.length)

  if (shift.value && !capsLock.value) {
    shift.value = false
  }
}

function deleteCharacter() {
  const { start, end } = getSelection()

  if (start !== end) {
    updateText(
      props.modelValue.slice(0, start) +
      props.modelValue.slice(end),
      start
    )

    return
  }

  if (start === 0) return

  const previousCharacter =
    Array.from(props.modelValue.slice(0, start)).pop()

  const position = start - previousCharacter.length

  updateText(
    props.modelValue.slice(0, position) +
    props.modelValue.slice(start),
    position
  )
}

// Suppression continue

function repeatDelete() {
  if (repeatPosition === null || repeatPosition <= 0) {
    return
  }

  const previousCharacter =
    Array.from(
      repeatValue.slice(0, repeatPosition)
    ).pop()

  const position =
    repeatPosition - previousCharacter.length

  repeatValue =
    repeatValue.slice(0, position) +
    repeatValue.slice(repeatPosition)

  repeatPosition = position

  updateText(repeatValue, repeatPosition)
}

// Gestion des majuscules

function toggleShift() {
  const now = Date.now()

  if (capsLock.value) {
    capsLock.value = false
    shift.value = false
    lastShiftPress = 0
    return
  }

  if (
    shift.value &&
    now - lastShiftPress <= DOUBLE_SHIFT_DELAY
  ) {
    capsLock.value = true
    shift.value = true
    lastShiftPress = 0
    return
  }

  shift.value = !shift.value
  lastShiftPress = now
}

// Traitement des touches

function handleKey(key) {
  switch (key) {
    case '{shift}':
      toggleShift()
      break

    case '{bksp}':
      deleteCharacter()
      break

    case '{space}':
      insertCharacter(' ')
      break

    case '{symbols}':
      symbols.value = true
      extraSymbols.value = false
      break

    case '{letters}':
      symbols.value = false
      extraSymbols.value = false
      break

    case '{extra}':
      extraSymbols.value = !extraSymbols.value
      break

    case '{enter}':
      emit('submit')
      break

    default:
      insertCharacter(getKeyLabel(key))
  }
}

// Menu des accents

function openAccents(key, rect) {
  const characters = accents[key].map(character =>
    shift.value || capsLock.value
      ? character.toUpperCase()
      : character
  )

  const popupWidth = Math.min(
    characters.length * 44 + 12,
    window.innerWidth - 16
  )

  const left = Math.max(
    8,
    Math.min(
      rect.left + rect.width / 2 - popupWidth / 2,
      window.innerWidth - popupWidth - 8
    )
  )

  accentMenu.value = {
    characters,
    left,
    top: Math.max(8, rect.top - 62)
  }
}

function selectAccent(character) {
  insertCharacter(character)
  closeAccents()
}

function closeAccents() {
  accentMenu.value = null
}

// Gestion des appuis tactiles

function handlePointerDown(event, key) {
  if (event.button !== 0) return

  cancelPress()
  closeAccents()

  pressedKey = key
  longPressTriggered = false

  const rect =
    event.currentTarget.getBoundingClientRect()

  event.currentTarget.setPointerCapture?.(
    event.pointerId
  )

  if (key === '{bksp}') {
    pressTimer = setTimeout(() => {
      longPressTriggered = true

      const { start, end } = getSelection()

      repeatValue =
        props.modelValue.slice(0, start) +
        props.modelValue.slice(end)

      repeatPosition = start

      if (start !== end) {
        updateText(repeatValue, repeatPosition)
      } else {
        repeatDelete()
      }

      repeatTimer = setInterval(
        repeatDelete,
        DELETE_REPEAT_DELAY
      )
    }, LONG_PRESS_DELAY)

    return
  }

  if (!symbols.value && accents[key]) {
    pressTimer = setTimeout(() => {
      longPressTriggered = true
      openAccents(key, rect)
    }, LONG_PRESS_DELAY)
  }
}

function handlePointerUp(key) {
  if (pressedKey !== key) return

  const wasLongPress = longPressTriggered

  cancelPress()

  if (!wasLongPress) {
    handleKey(key)
  }
}

function handleAccessibleClick(event, key) {
  // Permet l'activation avec Entrée ou Espace
  // sans insérer deux fois le caractère.

  if (event.detail === 0 && !pressedKey) {
    handleKey(key)
  }
}

function cancelPress() {
  clearTimeout(pressTimer)
  clearInterval(repeatTimer)

  pressTimer = null
  repeatTimer = null
  pressedKey = null
  longPressTriggered = false
  repeatValue = null
  repeatPosition = null
}

function closeKeyboard() {
  cancelPress()
  closeAccents()
  emit('close')
}

onBeforeUnmount(() => {
  cancelPress()
  closeAccents()
})
</script>

<style scoped>
.touch-keyboard {
  width: 100%;
  flex-shrink: 0;
  box-sizing: border-box;
  padding: 6px;
  background: #d1d5db;
  border-top: 1px solid #bfc3c9;
  border-radius: 14px 14px 0 0;
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
}

.keyboard-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 4px 6px;
  color: #444;
  font-size: 13px;
  font-weight: 600;
}

.keyboard-close {
  width: 48px;
  height: 32px;
  border: none;
  border-radius: 8px;
  background: #b9bec6;
  color: #222;
  font-size: 26px;
  cursor: pointer;
}

.keyboard-row {
  display: flex;
  justify-content: center;
  gap: 4px;
  margin-bottom: 7px;
}

.keyboard-row:last-of-type {
  margin-bottom: 0;
}

.keyboard-row-1 {
  padding: 0 4%;
}

.keyboard-key {
  flex: 1;
  min-width: 0;
  height: clamp(40px, 6dvh, 72px);
  padding: 0;
  border: none;
  border-radius: 6px;
  background: #fff;
  color: #222;
  font-family: inherit;
  font-size: clamp(17px, 2.8dvh, 28px);
  font-weight: 500;
  box-shadow: 0 2px 0 #9ca3af;
  cursor: pointer;
  touch-action: none;
}

.keyboard-key:active {
  background: #e5e7eb;
  transform: translateY(1px);
  box-shadow: 0 1px 0 #9ca3af;
}

.special-key {
  background: #aeb5bf;
}

.shift-key,
.delete-key {
  flex: 1.4;
  font-size: 24px;
}

.shift-active {
  background: #fff;
  color: #861f41;
}

.layout-key {
  flex: 1.5;
  font-size: clamp(12px, 1.8dvh, 18px);
}

.space-key {
  flex: 5;
  background: #fff;
  font-size: clamp(13px, 2dvh, 20px);
}

.send-key {
  flex: 2;
  background: #861f41;
  color: #fff;
  font-size: clamp(11px, 1.7dvh, 18px);
  font-weight: 600;
}

.send-key:active {
  background: #681832;
}

.accent-overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
}

.accent-popup {
  position: fixed;
  display: flex;
  gap: 3px;
  max-width: calc(100vw - 16px);
  box-sizing: border-box;
  padding: 6px;
  border-radius: 10px;
  background: #fff;
  box-shadow: 0 4px 18px rgba(0, 0, 0, 0.25);
}

.accent-key {
  flex: 1;
  width: 41px;
  min-width: 0;
  height: 44px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: #f0f1f3;
  color: #222;
  font-size: 22px;
  cursor: pointer;
  touch-action: manipulation;
}

.accent-key:active {
  background: #861f41;
  color: #fff;
}

.keyboard-key:focus-visible,
.accent-key:focus-visible,
.keyboard-close:focus-visible {
  outline: 3px solid #861f41;
  outline-offset: 2px;
}

@media (max-width: 380px) {
  .touch-keyboard {
    padding: 4px;
  }

  .keyboard-row {
    gap: 3px;
    margin-bottom: 5px;
  }

  .keyboard-key {
    font-size: 17px;
  }

  .layout-key,
  .send-key,
  .space-key {
    font-size: 12px;
  }
}
</style>
