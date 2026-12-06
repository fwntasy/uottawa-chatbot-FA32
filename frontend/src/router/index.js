
import { createRouter, createWebHistory } from 'vue-router'

import Chat from '../Chat.vue'
import Resume from '../Resume.vue'
import HologramCalibration from '../HologramCalibration.vue'

const routes = [
  {
    path: '/',
    component: Chat
  },
  {
    path: '/resume/:token',
    component: Resume
  },
  {
    path: '/calibration',
    component: HologramCalibration
  }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

export default router
