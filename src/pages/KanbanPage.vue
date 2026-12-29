<script setup>
// src/pages/KanbanPage.vue — Kanban-дошка з офлайн-чергою змін статусу (робота 2.15)
// і лічильником невирішених конфліктів статусу (робота 2.16).
// Картки — зі знімка snapshots (останній стан, підтверджений D1); незавершені наміри з outbox
// накладаються поверх знімка відразу після запису в IndexedDB.
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { readBoard, enqueue, dismiss, onBoardChange } from '../services/boardDb.js';
import { syncBoard } from '../services/syncBoard.js';
import { isStatusConflict } from '../services/statusConflict.js';
import { session } from '../services/secureApi.js';

const props = defineProps({ owner: { type: String, required: true } });

const columns = [
  { status: 'todo', title: 'Нові' },
  { status: 'in_progress', title: 'У роботі' },
  { status: 'done', title: 'Виконано' },
];
const labels = Object.fromEntries(columns.map(c => [c.status, c.title]));

const cards = ref([]);
const pending = ref([]);
const online = ref(navigator.onLine);
const syncing = ref(false);
const error = ref('');

const pendingById = computed(() => new Map(pending.value.map(edit => [edit.taskId, edit])));
// Відкладені вибори, які не вдалося застосувати (409 — конфлікт, 404 — картка недоступна)
const issues = computed(() => pending.value.filter(edit => edit.issue));
// Робота 2.16: скільки записів черги сервер відхилив через розбіжність статусів (HTTP 409).
// Запис із 404 лишається в черзі до рішення користувача, але конфліктом не вважається.
const conflictCount = computed(() => pending.value.filter(isStatusConflict).length);

// Статус на екрані: намір без конфлікту показується поверх підтвердженого знімка
function shownStatus(card) {
  const edit = pendingById.value.get(card.id);
  return edit && !edit.issue ? edit.status : card.status;
}
const board = computed(() => columns.map(column => ({
  ...column,
  cards: cards.value.filter(card => shownStatus(card) === column.status),
})));

async function reload() {
  const state = await readBoard(props.owner);
  cards.value = state.cards;
  pending.value = state.pending;
}

async function sync() {
  if (syncing.value) return;
  syncing.value = true;
  error.value = '';
  try {
    await syncBoard(props.owner, session.get());
  } catch (e) {
    // TypeError: Failed to fetch — мережі немає, зміни лишаються в черзі
    error.value = e.status ? e.message
      : 'Немає зв’язку з сервером. Зміни збережено в черзі браузера.';
  } finally {
    syncing.value = false;
    await reload();
  }
}

async function move(card, status) {
  error.value = '';
  try {
    await enqueue(props.owner, card, status);
  } catch (e) {
    error.value = e.name === 'ConstraintError'
      ? 'Попередню зміну цієї картки ще не узгоджено.' : e.message;
  }
  await reload();
  if (navigator.onLine) await sync();
}

// «Прийняти стан сервера» (409) або «Прибрати намір» (404)
async function resolve(edit) {
  await dismiss(props.owner, edit.taskId, edit.opId);
  await reload();
}

const goOnline = () => { online.value = true; sync(); };
const goOffline = () => { online.value = false; };
let stopListening = () => {};

onMounted(async () => {
  window.addEventListener('online', goOnline);
  window.addEventListener('offline', goOffline);
  // інша вкладка цього профілю змінила чергу або знімок — перечитати IndexedDB
  stopListening = onBoardChange(message => {
    if (message?.owner === props.owner && !syncing.value) reload();
  });
  await reload();
  if (navigator.onLine) await sync();
});
onUnmounted(() => {
  window.removeEventListener('online', goOnline);
  window.removeEventListener('offline', goOffline);
  stopListening();
});
</script>

<template>
  <f7-block class="board-block">
    <p class="board-state" data-test="board-state">
      {{ online ? 'Онлайн' : 'Офлайн' }}
      · У черзі: <span data-test="queue-count">{{ pending.length }}</span>
      · Конфліктів: <span data-test="conflict-count">{{ conflictCount }}</span>
    </p>
    <f7-button outline :disabled="syncing" @click="sync">
      {{ syncing ? 'Синхронізація…' : 'Синхронізувати' }}
    </f7-button>
    <p v-if="error" class="board-error" role="alert">{{ error }}</p>

    <div v-for="edit in issues" :key="edit.opId" class="board-issue" role="status">
      <p><b>{{ edit.title }}</b> · {{ edit.issue }}</p>
      <p>Ваш вибір: {{ labels[edit.status] }}.</p>
      <button type="button" class="issue-button" @click="resolve(edit)">
        {{ isStatusConflict(edit) ? 'Прийняти стан сервера' : 'Прибрати намір' }}
      </button>
    </div>

    <div class="board">
      <section v-for="column in board" :key="column.status" class="board-column">
        <h3>{{ column.title }}</h3>
        <p v-if="!column.cards.length" class="board-empty">Немає карток</p>
        <article v-for="card in column.cards" :key="card.id" class="board-card" :data-task="card.id">
          <b>{{ card.title }}</b>
          <small v-if="pendingById.get(card.id)?.issue" class="mark mark-conflict">Конфлікт</small>
          <small v-else-if="pendingById.get(card.id)" class="mark">Очікує</small>
          <label>Статус
            <select :value="shownStatus(card)" :disabled="pendingById.has(card.id)"
              @change="move(card, $event.target.value)">
              <option v-for="option in columns" :key="option.status" :value="option.status">
                {{ option.title }}
              </option>
            </select>
          </label>
        </article>
      </section>
    </div>
  </f7-block>
</template>

<style scoped>
.board-block { margin-top: 12px; }
.board-state { margin: 0 0 8px; color: #555; font-size: 14px; }
.board-error { color: #b00020; }
.board-issue { margin: 12px 0; padding: 10px 12px; border-radius: 8px; background: #fdf0c8; }
.board-issue p { margin: 0 0 6px; }
.issue-button { width: 100%; padding: 4px; border: 1px solid #777; border-radius: 3px;
  background: #f3f3f3; font: inherit; cursor: pointer; }
.board { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 12px; }
.board-column { padding: 10px; border-radius: 8px; background: #eef1f5; min-height: 120px; }
.board-column h3 { margin: 0 0 8px; font-size: 16px; }
.board-empty { margin: 0; color: #666; font-size: 14px; }
.board-card { display: flex; flex-direction: column; gap: 4px; margin-bottom: 8px; padding: 10px;
  border-radius: 8px; background: #fff; box-shadow: 0 1px 2px rgb(0 0 0 / 8%); }
.mark { color: #666; }
.mark-conflict { color: #b00020; }
.board-card label { display: flex; flex-direction: column; gap: 4px; font-size: 14px; }
.board-card select { width: max-content; min-width: 110px; padding: 4px 6px;
  border: 1px solid #999; border-radius: 4px; background: #fff; }
.board-card select:disabled { color: #555; background: #f6f6f6; }
@media (max-width: 640px) { .board { grid-template-columns: 1fr; } }
</style>
