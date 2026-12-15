// src/store/auth.js — Pinia-сховище автентифікації (робота 2.14).
// Сховища попередніх робіт лежать у src/store/, тому файл тут (у методичці — src/stores/auth.js).
import { defineStore } from 'pinia';
import { api, session } from '../services/secureApi.js';
import { deleteUserCache, deleteOtherUsersCaches } from '../services/userCache.js';

// дод. завдання 1: повідомлення про завершення сесії
const notices = {
  'Session expired': 'Строк дії сесії завершився. Увійдіть повторно.',
  Unauthorized: 'Сесія недійсна або вже завершена на сервері. Увійдіть повторно.',
};
let expiryTimer = null;

export const useAuthStore = defineStore('auth', {
  state: () => ({ user: null, ready: false, expiresAt: null, notice: '', lastEmail: '' }),
  getters: { authenticated: state => Boolean(state.user) },
  actions: {
    reset() {
      clearTimeout(expiryTimer);
      session.clear();
      this.user = null;
      this.expiresAt = null;
    },
    // дод. завдання 1: таймер до expiresAt — після нього показуємо форму входу з повідомленням
    schedule(expiresAt) {
      clearTimeout(expiryTimer);
      this.expiresAt = expiresAt ?? null;
      if (!expiresAt) return;
      const delay = Math.max(expiresAt * 1000 - Date.now(), 0);
      expiryTimer = setTimeout(() => this.expire('Session expired'), delay);
    },
    // Викликається таймером або подією taskflow:unauthorized (сервер повернув 401)
    expire(reason) {
      if (this.user) this.lastEmail = this.user.email;
      this.notice = notices[reason] ?? notices.Unauthorized;
      this.reset();
    },
    async restore() {
      try {
        if (session.get()) {
          const { expiresAt, ...user } = await api('/auth/me');
          this.user = user;
          this.schedule(expiresAt);
        }
      } catch (error) {
        if (error.status === 401) this.reset();
        else throw error;
      } finally { this.ready = true; }
    },
    async authenticate(mode, email, password) {
      const { token, user, expiresAt } = await api(`/auth/${mode}`, 'POST', {
        email, password,
      });
      session.set(token);
      this.user = user;
      this.notice = '';
      this.schedule(expiresAt);
      // дод. завдання 4: локальні дані інших акаунтів у цьому браузері видаляються
      deleteOtherUsersCaches(user.id).catch(() => {});
    },
    async logout() {
      const id = this.user?.id;
      try { await api('/auth/logout', 'POST'); }
      catch (error) {
        if (error.status !== 401) throw error; // мережа недоступна — сесію не завершено
      }
      this.reset();
      this.notice = '';
      // дод. завдання 4: локальна копія даних акаунта видаляється при виході
      if (id) await deleteUserCache(id).catch(() => {});
    },
  },
});
