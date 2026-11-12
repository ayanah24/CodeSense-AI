import api from './client.js';

const API_BASE = '/api';

export async function fetchApiKeys() {
    const res = await api.get(`${API_BASE}/keys`);
    return res.data.keys;
}

export async function generateApiKey(name) {
    const res = await api.post(`${API_BASE}/keys`, { name });
    return res.data; // { apiKey, keyPrefix, name }
}

export async function revokeApiKey(keyId) {
    const res = await api.delete(`${API_BASE}/keys/${keyId}`);
    return res.data; // { message: "Key revoked" }
}