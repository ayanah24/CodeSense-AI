import axios from 'axios';

let inMemoryCsrfToken = '';

export function setCsrfToken(token) {
  if (token && typeof token === 'string') {
    inMemoryCsrfToken = token;
  }
}

export function getCsrfToken() {
  if (typeof document !== 'undefined') {
    const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/);
    if (match) {
      return decodeURIComponent(match[1]);
    }
  }
  return inMemoryCsrfToken;
}

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:3000',
  withCredentials: true,
  xsrfCookieName: 'XSRF-TOKEN',
  xsrfHeaderName: 'X-XSRF-TOKEN',
});

api.interceptors.request.use((config) => {
  const token = getCsrfToken();
  if (token) {
    config.headers['X-CSRF-Token'] = token;
    config.headers['X-XSRF-TOKEN'] = token;
  }
  return config;
});

export default api;
