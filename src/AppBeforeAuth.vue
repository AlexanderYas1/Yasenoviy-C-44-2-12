<!--
  Робота 2.14: попередній App.vue (роботи 2.3–2.13) — маршрути, TabBar, усі сторінки.
  Збережено без змін; тимчасово не підключено, бо src/App.vue тепер — навчальна оболонка
  з входом. Повна інтеграція UI з обліковими записами — робота № 12.
-->
<template>
  <f7-app v-bind="f7params">
    <f7-view main url="/" class="safe-areas" />
  </f7-app>
</template>

<script setup>
import routes from './routes.js';

const f7params = {
  name: 'TaskFlow',
  id: 'com.taskflow.app',
  theme: 'auto',
  routes,
};
</script>
