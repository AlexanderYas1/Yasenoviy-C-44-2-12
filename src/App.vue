<script setup>
// Роботи 2.14–2.15: навчальна оболонка — вхід/реєстрація або приватна частина.
// Попередній App.vue (до автентифікації) збережено як AppBeforeAuth.vue.
// Робота 2.15: після підтвердження сесії відкривається Kanban-дошка (owner = auth.user.id),
// перемикач «Завдання і проєкти» відкриває форму CRUD роботи 2.14 (SecureWorkspace).
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useAuthStore } from './store/auth.js';
import AuthPage from './pages/AuthPage.vue';
import KanbanPage from './pages/KanbanPage.vue';
import SecureWorkspace from './pages/SecureWorkspace.vue';

const auth = useAuthStore();
const error = ref('');
const view = ref('board');
const busy = ref(false);
// дод. завдання 1 роботи 2.14: причина 401 → повідомлення на формі входу
const unauthorized = event => auth.expire(event.detail);
// дод. завдання 1 роботи 2.14: користувач бачить, до котрої години діє сесія
const sessionUntil = computed(() => auth.expiresAt
  ? new Date(auth.expiresAt * 1000).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })
  : '');

// Сесію перевіряє сервер. Без мережі (оновлення прогрітої вкладки офлайн) оболонка
// з кешу Service Worker показує «Повторити»; приватна дошка чекає повторної перевірки.
async function restore() {
  error.value = '';
  auth.ready = false;
  try { await auth.restore(); }
  catch (e) {
    error.value = e.status ? e.message : 'Немає зв’язку з сервером';
  }
}

async function logout() {
  busy.value = true;
  try { await auth.logout(); view.value = 'board'; }
  catch (e) { error.value = e.status ? e.message : 'Немає зв’язку з сервером — вихід не виконано'; }
  finally { busy.value = false; }
}

onMounted(() => {
  window.addEventListener('taskflow:unauthorized', unauthorized);
  restore();
});
onUnmounted(() => window.removeEventListener('taskflow:unauthorized', unauthorized));
</script>

<template>
  <f7-app name="TaskFlow" theme="auto">
    <f7-view main>
      <f7-page>
        <f7-navbar title="TaskFlow" />
        <f7-block v-if="!auth.ready">Перевірка сесії…</f7-block>
        <f7-block v-else-if="error && !auth.authenticated" class="shell-retry" strong>
          <p>{{ error }}. Приватну дошку буде відкрито після перевірки сесії сервером.</p>
          <f7-button fill @click="restore">Повторити</f7-button>
        </f7-block>
        <template v-else-if="auth.authenticated">
          <f7-block strong class="user-bar">
            <p>{{ auth.user.email }}<span v-if="sessionUntil" class="session-until"> · сесія діє до {{ sessionUntil }}</span></p>
            <f7-segmented strong>
              <f7-button :active="view === 'board'" @click="view = 'board'">Дошка</f7-button>
              <f7-button :active="view === 'workspace'" @click="view = 'workspace'">Завдання і проєкти</f7-button>
            </f7-segmented>
            <f7-button class="logout" :disabled="busy" @click="logout">Вийти</f7-button>
            <p v-if="error" role="alert">{{ error }}</p>
          </f7-block>
          <KanbanPage v-if="view === 'board'" :key="auth.user.id" :owner="auth.user.id" />
          <SecureWorkspace v-else :key="auth.user.id" />
        </template>
        <AuthPage v-else />
      </f7-page>
    </f7-view>
  </f7-app>
</template>

<style scoped>
.user-bar p { margin: 0 0 10px; }
.session-until { color: #666; font-size: 14px; }
.logout { margin-top: 8px; }
</style>
