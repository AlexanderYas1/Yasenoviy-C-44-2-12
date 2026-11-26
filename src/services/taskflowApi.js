// taskflow/src/services/taskflowApi.js
// Окремий клієнт HTTP API. Pinia та IndexedDB поки не змінюємо.

export const API_BASE_URL =
  import.meta.env.VITE_TASKFLOW_API_URL || 'http://localhost:8787'
// Дод. завдання 4: типовий час очікування відповіді сервера, мс
const DEFAULT_TIMEOUT = 8000

// Помилка без HTTP-відповіді: перевищено час очікування або немає з'єднання
function connectionError(timedOut, timeout, cause) {
  const error = new Error(timedOut
    ? `Сервер API не відповів за ${timeout} мс. Спробуйте ще раз пізніше.`
    : 'Немає з’єднання з API. Перевірте, що taskflow-api запущено.')
  error.status = 0
  error.code = timedOut ? 'TIMEOUT' : 'NETWORK'
  error.cause = cause
  return error
}

async function apiRequest(path, options = {}) {
  const { timeout = DEFAULT_TIMEOUT, ...fetchOptions } = options
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)

  let response
  let data
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...fetchOptions,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(fetchOptions.body ? { 'Content-Type': 'application/json' } : {}),
        ...fetchOptions.headers,
      },
    })
    data = await response.json().catch(() => null)
  } catch (cause) {
    throw connectionError(controller.signal.aborted, timeout, cause)
  } finally {
    clearTimeout(timer)
  }
  // Час вичерпано під час читання тіла відповіді
  if (controller.signal.aborted) throw connectionError(true, timeout)

  if (!response.ok) {
    const error = new Error(data?.message || data?.error || 'Помилка API')
    error.status = response.status
    error.details = data
    throw error
  }

  return data
}

export function getHealth(options) {
  return apiRequest('/api/health', options)
}

// priority, limit, offset — дод. завдання 1–2
export function getTasks({ status = '', search = '', priority = '', limit, offset } = {}, options) {
  const params = new URLSearchParams()
  if (status) params.set('status', status)
  if (search) params.set('q', search)
  if (priority) params.set('priority', priority)
  if (limit !== undefined) params.set('limit', limit)
  if (offset !== undefined) params.set('offset', offset)

  const query = params.toString()
  return apiRequest(`/api/tasks${query ? `?${query}` : ''}`, options)
}

export function getTask(id, options) {
  return apiRequest(`/api/tasks/${encodeURIComponent(id)}`, options)
}

export function validateTask(task, options) {
  return apiRequest('/api/tasks/validate', {
    ...options,
    method: 'POST',
    body: JSON.stringify(task),
  })
}

// Дод. завдання 3: статистика демонстраційних завдань сервера
export function getStats(options) {
  return apiRequest('/api/stats', options)
}
