// client/src/api/repos.js
import api from './client.js';

const API_BASE = '/api';

export async function fetchConnectedRepos() {
  const res = await api.get(`${API_BASE}/repos`);
  return res.data.data;
}

export async function fetchGitHubRepos() {
  const res = await api.get(`${API_BASE}/repos/github`);
  return res.data.data;
}
export async function connectRepo(githubRepoId, repoName) {
  const res = await api.post(`${API_BASE}/repos/connect`, {
    githubRepoId,
    repoName,
  });
  return res.data.data;
}

export async function disconnectRepo(repoId) {
  const res = await api.post(`${API_BASE}/repos/disconnect`, { repoId });
  return res.data;
}

export async function indexRepo(repoId) {
  const res = await api.post(`${API_BASE}/repos/${repoId}/index`);
  return res.data;
}