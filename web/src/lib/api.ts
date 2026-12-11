/** 前端统一 API 客户端：自动带 Bearer 令牌（存 sessionStorage）。 */

const TOKEN_KEY = 'catinfo_token';

export function getToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
export function setToken(t: string): void {
  sessionStorage.setItem(TOKEN_KEY, t);
}
export function clearToken(): void {
  sessionStorage.removeItem(TOKEN_KEY);
}

export interface Meta {
  initialized: boolean;
  adminPath: string | null;
  siteDomain: string | null;
}

/** 站点外观设置（公开接口返回；默认值已在服务端填充）。 */
export interface PublicSiteSettings {
  siteName: string;
  themeColor: string;
  slogan: string;
  hasHomeImage: boolean;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T = unknown>(path: string, opts: RequestInit = {}, auth = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body && !(opts.headers && (opts.headers as Record<string, string>)['Content-Type'])) {
    headers['Content-Type'] = 'application/json';
  }
  if (auth) {
    const t = getToken();
    if (t) headers['Authorization'] = `Bearer ${t}`;
  }
  const res = await fetch(path, { ...opts, headers: { ...headers, ...((opts.headers as Record<string, string>) || {}) } });
  if (!res.ok) {
    let msg = `请求失败（${res.status}）`;
    try {
      const j = (await res.json()) as { error?: { message?: string } };
      if (j?.error?.message) msg = j.error.message;
    } catch {
      /* ignore */
    }
    if (res.status === 401 && auth) clearToken();
    throw new ApiError(msg, res.status);
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) return (await res.json()) as T;
  return res as unknown as T;
}

const post = (body: unknown) => JSON.stringify(body);
const put = (body: unknown) => JSON.stringify(body);

export const api = {
  meta: () => request<Meta>('/api/public/meta'),
  publicSettings: () => request<PublicSiteSettings>('/api/public/settings'),
  setupState: () => request<{ initialized: boolean; storageBackend: string | null }>('/api/setup/state'),
  setupSubmit: (b: unknown) => request('/api/setup/submit', { method: 'POST', body: post(b) }),
  setupImport: (b: unknown) => request<{ ok: boolean; imported: { pets: number; photos: number } }>(
    '/api/setup/import',
    { method: 'POST', body: post(b) }
  ),

  login: (password: string) => request<{ token: string; expiresIn: number }>('/api/admin/login', {
    method: 'POST',
    body: post({ password })
  }),

  listPets: () => request<{ pets: { id: string; name: string }[] }>('/api/admin/pets', {}, true),
  getPet: (id: string) => request<{ pet: unknown }>(`/api/admin/pets/${id}`, {}, true),
  createPet: (b: unknown) => request<{ pet: unknown }>('/api/admin/pets', { method: 'POST', body: post(b) }, true),
  renamePet: (id: string, name: string) =>
    request<{ pet: unknown }>(`/api/admin/pets/${id}`, { method: 'PATCH', body: post({ name }) }, true),
  deletePet: (id: string) => request(`/api/admin/pets/${id}`, { method: 'DELETE' }, true),
  uploadPhoto: (id: string, base64: string, contentType: string) =>
    request<{ pet: unknown }>(`/api/admin/pets/${id}/photo`, { method: 'PUT', body: put({ base64, contentType }) }, true),
  setBirth: (id: string, b: unknown) =>
    request<{ pet: unknown }>(`/api/admin/pets/${id}/birth`, { method: 'PUT', body: put(b) }, true),
  setNeuter: (id: string, b: unknown) =>
    request<{ pet: unknown }>(`/api/admin/pets/${id}/neuter`, { method: 'PUT', body: put(b) }, true),
  setReproduction: (id: string, b: unknown) =>
    request<{ pet: unknown }>(`/api/admin/pets/${id}/reproduction`, { method: 'PUT', body: put(b) }, true),
  setDeworming: (id: string, b: unknown) =>
    request<{ pet: unknown }>(`/api/admin/pets/${id}/deworming`, { method: 'PUT', body: put(b) }, true),
  setVaccinations: (id: string, b: unknown) =>
    request<{ pet: unknown; tripleProgress: unknown }>(
      `/api/admin/pets/${id}/vaccinations`,
      { method: 'PUT', body: put(b) },
      true
    ),
  setContact: (id: string, b: unknown) =>
    request<{ pet: unknown }>(`/api/admin/pets/${id}/contact`, { method: 'PUT', body: put(b) }, true),
  markLost: (id: string, b: unknown) =>
    request<{ pet: unknown }>(`/api/admin/pets/${id}/lost`, { method: 'POST', body: post(b) }, true),
  clearLost: (id: string) => request<{ pet: unknown }>(`/api/admin/pets/${id}/lost`, { method: 'DELETE' }, true),
  qrUrl: (id: string) => `/api/admin/pets/${id}/qr`,

  adminSettings: () => request<PublicSiteSettings>('/api/admin/settings', {}, true),
  saveSettings: (b: unknown) =>
    request<PublicSiteSettings>('/api/admin/settings', { method: 'PUT', body: put(b) }, true),
  uploadHomeImage: (base64: string, contentType: string) =>
    request<PublicSiteSettings>(
      '/api/admin/settings/home-image',
      { method: 'PUT', body: put({ base64, contentType }) },
      true
    ),
  deleteHomeImage: () =>
    request<PublicSiteSettings>('/api/admin/settings/home-image', { method: 'DELETE' }, true),

  publicPet: (id: string) => request<Record<string, unknown>>(`/api/public/pets/${id}`),
  photoUrl: (id: string) => `/api/public/pets/${id}/photo`
};

/** 带鉴权获取二维码 PNG（<img> 无法带 Bearer，故用 fetch 取 blob）。 */
export async function fetchQrBlob(id: string): Promise<Blob> {
  const t = getToken();
  const res = await fetch(`/api/admin/pets/${id}/qr`, {
    headers: t ? { Authorization: `Bearer ${t}` } : {}
  });
  if (!res.ok) throw new Error('二维码获取失败');
  return res.blob();
}
