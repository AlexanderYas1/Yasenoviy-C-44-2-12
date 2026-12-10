<template>
  <f7-page name="server-data">
    <f7-navbar title="Серверні дані" back-link="Назад" />
    <f7-block class="server-data">
      <p v-if="error" role="alert" class="server-error">{{ error }}</p>
      <p v-if="busy" role="status">Завантаження...</p>
      <button :disabled="busy" @click="load">Оновити дані</button>

      <!-- Дод. завдання: статистика GET /api/statistics (GROUP BY status) -->
      <section v-if="stats" class="server-stats" aria-label="Статистика D1">
        <span>Проєктів: <strong>{{ stats.projects }}</strong></span>
        <span>Завдань: <strong>{{ stats.total }}</strong></span>
        <span>До виконання: <strong>{{ stats.byStatus.todo }}</strong></span>
        <span>У роботі: <strong>{{ stats.byStatus.in_progress }}</strong></span>
        <span>Виконано: <strong>{{ stats.byStatus.done }}</strong></span>
      </section>

      <h2>Проєкти</h2>
      <form @submit.prevent="saveProject">
        <input v-model="project.name" required maxlength="100"
          placeholder="Назва проєкту" aria-label="Назва проєкту" />
        <textarea v-model="project.description" maxlength="2000"
          placeholder="Опис" aria-label="Опис проєкту" />
        <button :disabled="busy">{{ projectId ? 'Зберегти' : 'Додати' }}</button>
        <button type="button" :disabled="busy" @click="resetProject">Скасувати</button>
      </form>
      <article v-for="p in projects" :key="p.id">
        <strong>{{ p.name }}</strong><p>{{ p.description }}</p>
        <button :disabled="busy" @click="editProject(p)">Редагувати</button>
        <button :disabled="busy" @click="removeProject(p)">Видалити</button>
      </article>

      <h2>Завдання</h2>
      <form @submit.prevent="saveTask">
        <input v-model="task.title" required maxlength="150"
          placeholder="Назва завдання" aria-label="Назва завдання" />
        <textarea v-model="task.description" maxlength="2000"
          placeholder="Опис" aria-label="Опис завдання" />
        <label>Статус
          <select v-model="task.status">
            <option value="todo">До виконання</option>
            <option value="in_progress">У роботі</option>
            <option value="done">Виконано</option>
          </select>
        </label>
        <label>Пріоритет
          <select v-model="task.priority">
            <option value="low">Низький</option>
            <option value="medium">Середній</option>
            <option value="high">Високий</option>
          </select>
        </label>
        <label>Проєкт
          <select v-model="task.projectId">
            <option :value="null">Без проєкту</option>
            <option v-for="p in projects" :key="p.id" :value="p.id">
              {{ p.name }}
            </option>
          </select>
        </label>
        <!-- Дод. завдання: дедлайн (міграція 0002_add_due_date.sql) -->
        <label>Дедлайн
          <input v-model="task.dueDate" type="date" aria-label="Дедлайн завдання" />
        </label>
        <button :disabled="busy">{{ taskId ? 'Зберегти' : 'Додати' }}</button>
        <button type="button" :disabled="busy" @click="resetTask">Скасувати</button>
      </form>

      <!-- Дод. завдання: фільтр за статусом, пошук LIKE, пагінація limit/offset -->
      <div class="server-filters" aria-label="Фільтри завдань">
        <label>Фільтр за статусом
          <select v-model="filters.status">
            <option value="">Усі статуси</option>
            <option value="todo">До виконання</option>
            <option value="in_progress">У роботі</option>
            <option value="done">Виконано</option>
          </select>
        </label>
        <label>Пошук за назвою
          <input v-model="filters.q" type="search" maxlength="150" placeholder="Частина назви" />
        </label>
        <label>На сторінці
          <select v-model.number="filters.limit">
            <option :value="5">5</option>
            <option :value="10">10</option>
            <option :value="20">20</option>
          </select>
        </label>
      </div>
      <p class="server-page-info">
        Показано {{ tasks.length ? filters.offset + 1 : 0 }}–{{ filters.offset + tasks.length }} із {{ tasksTotal }}
      </p>

      <article v-for="t in tasks" :key="t.id">
        <strong>{{ t.title }}</strong><p>{{ t.description }}</p>
        <p>{{ t.status }} / {{ t.priority }} / {{ projectName(t.projectId) }}</p>
        <p v-if="t.dueDate" class="server-due">Дедлайн: {{ t.dueDate }}</p>
        <button :disabled="busy" @click="editTask(t)">Редагувати</button>
        <button :disabled="busy" @click="removeTask(t)">Видалити</button>
      </article>

      <div class="server-pager">
        <button type="button" :disabled="busy || filters.offset === 0" @click="changePage(-1)">← Попередня</button>
        <button type="button" :disabled="busy || filters.offset + tasks.length >= tasksTotal" @click="changePage(1)">Наступна →</button>
      </div>
    </f7-block>
  </f7-page>
</template>

<script setup>
import { onMounted, reactive, ref, watch } from 'vue';
import { projectsApi, tasksApi, listTasksPage, statisticsApi } from '../services/d1-client.js';

const projects = ref([]);
const tasks = ref([]);
const tasksTotal = ref(0);
const stats = ref(null);
const busy = ref(false);
const error = ref('');
const projectId = ref(null);
const taskId = ref(null);
const newProject = () => ({ name: '', description: '' });
const newTask = () => ({ title: '', description: '', status: 'todo',
  priority: 'medium', projectId: null, dueDate: '' });
const project = ref(newProject());
const task = ref(newTask());
const filters = reactive({ status: '', q: '', limit: 5, offset: 0 });

async function execute(action) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try { await action(); }
  catch (e) { error.value = e.message; }
  finally { busy.value = false; }
}

async function refresh() {
  const [p, page, s] = await Promise.all([
    projectsApi.list(),
    listTasksPage({ status: filters.status, q: filters.q.trim(), limit: filters.limit, offset: filters.offset }),
    statisticsApi.get(),
  ]);
  projects.value = p;
  tasks.value = page.data;
  tasksTotal.value = page.total;
  stats.value = s;
  // Сторінка стала порожньою (напр., після видалення) — повертаємось на попередню
  if (!page.data.length && filters.offset > 0) {
    filters.offset = Math.max(0, filters.offset - filters.limit);
    return refresh();
  }
  if (task.value.projectId && !p.some(x => x.id === task.value.projectId)) {
    task.value.projectId = null;
  }
}
const load = () => execute(refresh);
onMounted(load);

// Зміна фільтра повертає на першу сторінку; пошук чекає паузи у введенні
let searchTimer = null;
watch(() => [filters.status, filters.limit], () => { filters.offset = 0; load(); });
watch(() => filters.q, () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { filters.offset = 0; load(); }, 300);
});
function changePage(step) {
  filters.offset = Math.max(0, filters.offset + step * filters.limit);
  load();
}

function resetProject() {
  projectId.value = null;
  project.value = newProject();
}
function resetTask() {
  taskId.value = null;
  task.value = newTask();
}
function editProject(p) {
  projectId.value = p.id;
  project.value = { name: p.name, description: p.description };
}
function editTask(t) {
  taskId.value = t.id;
  task.value = { title: t.title, description: t.description,
    status: t.status, priority: t.priority, projectId: t.projectId, dueDate: t.dueDate ?? '' };
}
function projectName(id) {
  return projects.value.find(p => p.id === id)?.name || 'Без проєкту';
}
const saveProject = () => execute(async () => {
  if (projectId.value) await projectsApi.update(projectId.value, project.value);
  else await projectsApi.create(project.value);
  resetProject();
  await refresh();
});
const saveTask = () => execute(async () => {
  const data = { ...task.value, dueDate: task.value.dueDate || null };
  if (taskId.value) await tasksApi.update(taskId.value, data);
  else await tasksApi.create(data);
  resetTask();
  await refresh();
});
function removeProject(p) {
  if (!window.confirm(`Видалити проєкт ${p.name}?`)) return;
  return execute(async () => {
    await projectsApi.remove(p.id);
    if (projectId.value === p.id) resetProject();
    await refresh();
  });
}
function removeTask(t) {
  if (!window.confirm(`Видалити завдання ${t.title}?`)) return;
  return execute(async () => {
    await tasksApi.remove(t.id);
    if (taskId.value === t.id) resetTask();
    await refresh();
  });
}
</script>

<style scoped>
.server-data form, .server-data article {
  display: grid;
  gap: 8px;
  padding: 12px;
  margin: 12px 0;
  border: 1px solid var(--f7-list-item-border-color, #999);
  border-radius: 8px;
}
.server-data input, .server-data textarea, .server-data select,
.server-data button {
  box-sizing: border-box;
  width: 100%;
  padding: 8px;
  min-height: 40px;
  border: 1px solid #888;
  border-radius: 6px;
  color: inherit;
  background: transparent;
}
.server-data button { cursor: pointer; }
.server-data button:disabled { opacity: .5; cursor: default; }
.server-data p { overflow-wrap: anywhere; }
/* Додаткові завдання: статистика, фільтри, пагінація */
.server-error { padding: 8px 12px; border: 1px solid #c0392b; border-radius: 6px; color: #c0392b; }
.server-stats, .server-filters, .server-pager { display: grid; gap: 8px; margin: 12px 0; }
.server-stats { grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); }
.server-stats span { padding: 8px; border: 1px solid var(--f7-list-item-border-color, #999); border-radius: 6px; }
.server-filters { grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
.server-pager { grid-template-columns: 1fr 1fr; }
.server-page-info, .server-due { margin: 4px 0; opacity: .8; }
</style>
