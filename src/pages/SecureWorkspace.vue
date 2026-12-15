<script setup>
// Робота 2.14: приватний робочий простір — CRUD завдань і проєктів поточного користувача.
// Адаптація до схеми роботи 2.13: UUID, поле projectId, дедлайн dueDate.
import { ref, computed, onMounted } from 'vue';
import { api } from '../services/secureApi.js';
import { useAuthStore } from '../store/auth.js';
import { saveSnapshot, readSnapshot } from '../services/userCache.js';

const auth = useAuthStore();
const kind = ref('tasks');
const rows = ref([]);
const projects = ref([]);
const editing = ref(null);
const title = ref('');
const status = ref('todo');
const priority = ref('medium');
const description = ref('');
const projectId = ref(null);
const dueDate = ref('');
const error = ref('');
const offline = ref('');
const busy = ref(false);

const statusLabels = { todo: 'Нове', in_progress: 'У процесі', done: 'Виконано' };
const priorityLabels = { low: 'Низький', medium: 'Середній', high: 'Високий' };
const clock = value => new Date(value).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
// дод. завдання 1: користувач бачить, до котрої години діє сесія
const sessionUntil = computed(() => auth.expiresAt ? clock(auth.expiresAt * 1000) : '');

function details(row) {
  if (kind.value === 'projects') return '';
  const project = projects.value.find(p => p.id === row.projectId)?.name;
  return [statusLabels[row.status], `пріоритет: ${priorityLabels[row.priority]}`,
    project, row.dueDate && `до ${row.dueDate}`].filter(Boolean).join(' · ');
}

function reset() {
  editing.value = null; title.value = ''; description.value = '';
  status.value = 'todo'; priority.value = 'medium'; projectId.value = null; dueDate.value = '';
}

async function load() {
  const userId = auth.user.id;
  try {
    projects.value = await api('/projects');
    rows.value = kind.value === 'projects' ? projects.value : await api('/tasks');
    offline.value = '';
    // дод. завдання 4: копія лише власних записів — у базі IndexedDB цього користувача
    await saveSnapshot(userId, 'projects', projects.value).catch(() => {});
    if (kind.value === 'tasks') await saveSnapshot(userId, 'tasks', rows.value).catch(() => {});
  } catch (e) {
    if (e.status && e.status < 500) throw e; // 401/404 тощо — не проблема мережі
    const cachedProjects = await readSnapshot(userId, 'projects').catch(() => null);
    const cached = kind.value === 'projects' ? cachedProjects
      : await readSnapshot(userId, 'tasks').catch(() => null);
    if (!cached) throw e;
    projects.value = cachedProjects?.rows ?? [];
    rows.value = cached.rows;
    offline.value = `Сервер недоступний — показано локальну копію акаунта ${auth.user.email} (збережено о ${clock(cached.savedAt)}).`;
  }
}

async function run(action) {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try { await action(); }
  catch (e) { error.value = e.message; }
  finally { busy.value = false; }
}

function edit(row) {
  editing.value = row.id; title.value = row.title ?? row.name;
  description.value = row.description ?? ''; status.value = row.status ?? 'todo';
  priority.value = row.priority ?? 'medium'; projectId.value = row.projectId ?? null;
  dueDate.value = row.dueDate ?? '';
}

function save() { return run(async () => {
  const data = kind.value === 'projects' ? { name: title.value } : {
    title: title.value, description: description.value, status: status.value,
    priority: priority.value, projectId: projectId.value, dueDate: dueDate.value || null,
  };
  const base = `/${kind.value}`;
  await api(editing.value === null ? base : `${base}/${editing.value}`,
    editing.value === null ? 'POST' : 'PUT', data);
  reset(); await load();
}); }

function remove(id) { return run(async () => {
  await api(`/${kind.value}/${id}`, 'DELETE'); reset(); await load();
}); }

onMounted(() => run(load));
</script>

<template>
  <f7-block strong>
    <p>{{ auth.user.email }}<span v-if="sessionUntil" class="session-until"> · сесія діє до {{ sessionUntil }}</span></p>
    <f7-button :disabled="busy" @click="run(() => auth.logout())">
      Вийти
    </f7-button>
    <label>Розділ
      <select v-model="kind" :disabled="busy"
        @change="reset(); run(load)">
        <option value="tasks">Завдання</option>
        <option value="projects">Проєкти</option>
      </select>
    </label>
    <form @submit.prevent="save">
      <fieldset :disabled="busy">
        <p><label>Назва <input v-model="title" required :maxlength="kind === 'projects' ? 100 : 150"></label></p>
        <template v-if="kind === 'tasks'">
          <p><label>Опис <textarea v-model="description" maxlength="2000" /></label></p>
          <p><label>Статус <select v-model="status">
            <option value="todo">Нове</option>
            <option value="in_progress">У процесі</option>
            <option value="done">Виконано</option>
          </select></label></p>
          <p><label>Пріоритет <select v-model="priority">
            <option value="low">Низький</option><option value="medium">Середній</option>
            <option value="high">Високий</option>
          </select></label></p>
          <p><label>Проєкт <select v-model="projectId">
            <option :value="null">Без проєкту</option>
            <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select></label></p>
          <p><label>Дедлайн <input v-model="dueDate" type="date"></label></p>
        </template>
        <button class="button button-fill" type="submit">
          {{ editing === null ? 'Створити' : 'Зберегти' }}
        </button>
        <button class="button" type="button" @click="reset">Скасувати</button>
      </fieldset>
    </form>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="offline" class="offline-note" role="status">{{ offline }}</p>
    <p v-if="!rows.length">Немає записів</p>
  </f7-block>
  <f7-list>
    <f7-list-item v-for="row in rows" :key="row.id" :title="row.title ?? row.name" :footer="details(row)">
      <template #after>
        <f7-button :disabled="busy" @click="edit(row)">Ред.</f7-button>
        <f7-button :disabled="busy" @click="remove(row.id)">Вид.</f7-button>
      </template>
    </f7-list-item>
  </f7-list>
</template>

<style scoped>
/* Поля — у тому ж стилі, що й на формі входу (AuthPage.vue): Framework7 прибирає рамки select і textarea */
input, textarea, select { display: block; width: 100%; border: 1px solid #999;
  padding: 8px; border-radius: 6px; box-sizing: border-box; }
.session-until { color: #666; font-size: 14px; }
.offline-note { padding: 8px 10px; border-radius: 6px; background: #fff4e5; color: #8a4b00; }
</style>
