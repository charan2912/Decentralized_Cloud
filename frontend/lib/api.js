/* Backend URL — default to same host as frontend (works over LAN too) */
let API = 'http://localhost:3001';
if (typeof window !== 'undefined') {
  API = window.API_URL || `http://${window.location.hostname}:3001`;
}

let token = null;

/* Load token from localStorage */
if (typeof window !== 'undefined') {
  const saved = localStorage.getItem('auth_token');
  if (saved) token = saved;
}

export function getApiUrl() { return API; }

export function setAuthToken(t) {
  token = t;
  if (t) localStorage.setItem('auth_token', t);
  else localStorage.removeItem('auth_token');
}

export function getAuthToken() { return token; }
export function isAuthenticated() { return !!token; }
export function clearAuth() { setAuthToken(null); }

/* Safe JSON parse — returns null if body isn't JSON (e.g. HTML error page) */
export async function parseJson(res) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export async function api(path, options = {}) {
  const headers = { ...options.headers };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  try {
    const res = await fetch(`${API}${path}`, { ...options, headers });
    if (res.status === 401) {
      clearAuth();
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('auth-changed'));
    }
    return res;
  } catch (err) {
    /* Network error — throw a clean, informative error */
    throw new Error(`Cannot reach backend at ${API} — is it running?`);
  }
}

/* ── OAuth ── */
export async function oauthLogin(provider) {
  const res = await api(`/auth/${provider}/authorize`);
  const { url } = await res.json();
  window.location.href = url;
}

export async function updateUserEmail(email) {
  // Stub implementation - in a real app this would call the backend
  return { ok: true };
}

export async function submitJob(jobData) {
  const res = await api('/submit-job', {
    method: 'POST',
    body: JSON.stringify({ jobData }),
  });
  return await parseJson(res);
}

/* ── User ── */
export async function fetchUser() {
  const res = await api('/auth/me');
  const data = await parseJson(res);
  return data ? data.user : null;
}

/* ── File Management ── */
export async function uploadFile(file) {
  const form = new FormData();
  form.append('file', file);
  const res = await api('/upload-file', {
    method: 'POST',
    body: form,
  });
  return await parseJson(res);
}

export async function downloadFile(cid) {
  const res = await api(`/files/${cid}`, {
    method: 'GET',
  });
  return await parseJson(res);
}

/* ── Job Management ── */
export async function fetchJob(id) {
  const res = await api(`/jobs/${id}`, {
    method: 'GET',
  });
  return await parseJson(res);
}

export async function fetchJobs() {
  const res = await api('/jobs', {
    method: 'GET',
  });
  return await parseJson(res);
}

/* ── Function Tokenization Demo ── */
export async function functionTokenizationDemo(params, network = 'local') {
  const res = await api('/api/function-tokenization/demo', {
    method: 'POST',
    body: JSON.stringify({ params, network }),
  });
  return await parseJson(res);
}

export async function fetchMyFiles() {
  const res = await api('/auth/files');
  const data = await parseJson(res);
  return data?.files || [];
}
