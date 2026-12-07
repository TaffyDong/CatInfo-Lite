<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { unzipSync, strFromU8 } from 'fflate';
import { api } from '../lib/api';

const STEP_TITLES = ['部署方式', '后台路径', '后台密码', '存储位置', '站点域名', '快速导入'];
const step = ref(0);
const busy = ref(false);
const err = ref('');

// 表单状态（向导进行中本地缓存）
const form = ref({
  deployment: 'server' as 'server' | 'serverless',
  storageBackend: 'local' as string,
  adminPath: 'admin',
  password: '',
  password2: '',
  siteDomain: '',
  importZipName: '' as string,
  importData: null as any,
  importPhotos: [] as any[]
});

const STORAGE_KEY = 'catinfo_setup_draft';
onMounted(() => {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) Object.assign(form.value, JSON.parse(raw));
  } catch {
    /* ignore */
  }
});
function persist() {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...form.value, importData: null, importPhotos: [] }));
  } catch {
    /* ignore */
  }
}

function validateAdminPath(p: string): string {
  if (!/^[A-Za-z]/.test(p)) return '必须以字母开头';
  if (!/^[A-Za-z0-9_\-/]+$/.test(p)) return '只能包含字母、数字、_、-、/';
  const segs = p.split('/').filter(Boolean);
  for (const s of segs) if (/^\d{3}$/.test(s)) return '不能包含 3 位纯数字的路径段（会与访客路由冲突）';
  return '';
}

const adminPathErr = computed(() => validateAdminPath(form.value.adminPath));

function next() {
  err.value = '';
  if (step.value === 1) {
    if (adminPathErr.value) {
      err.value = adminPathErr.value;
      return;
    }
  }
  if (step.value === 2) {
    if (!form.value.password) {
      err.value = '密码不能为空';
      return;
    }
    if (form.value.password !== form.value.password2) {
      err.value = '两次输入的密码不一致';
      return;
    }
  }
  if (step.value === 0) {
    form.value.storageBackend = form.value.deployment === 'server' ? 'local' : form.value.storageBackend === 'local' ? 'd1' : form.value.storageBackend;
  }
  persist();
  if (step.value < 5) step.value += 1;
}
function prev() {
  err.value = '';
  if (step.value > 0) step.value -= 1;
}

async function onZipChange(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  err.value = '';
  try {
    const buf = new Uint8Array(await file.arrayBuffer());
    const files = unzipSync(buf);
    const dataBytes = files['data.json'];
    if (!dataBytes) throw new Error('ZIP 中缺少 data.json');
    const data = JSON.parse(strFromU8(dataBytes));
    const photos: any[] = [];
    for (const name of Object.keys(files)) {
      if (name.startsWith('photos/') && !name.endsWith('/')) {
        const fname = name.split('/').pop() as string;
        const contentType = fname.endsWith('.png') ? 'image/png' : 'image/jpeg';
        const bytes = files[name];
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        photos.push({ filename: fname, contentType, base64: btoa(bin) });
      }
    }
    form.value.importZipName = file.name;
    form.value.importData = data;
    form.value.importPhotos = photos;
  } catch (e: unknown) {
    err.value = '解析 ZIP 失败：' + ((e as Error).message || '未知错误');
    form.value.importZipName = '';
    form.value.importData = null;
    form.value.importPhotos = [];
  }
}

async function finish() {
  err.value = '';
  busy.value = true;
  try {
    // 若有导入数据，先导入（向导提交前）
    if (form.value.importData) {
      await api.setupImport({ data: form.value.importData, photos: form.value.importPhotos });
    }
    await api.setupSubmit({
      deployment: form.value.deployment,
      storageBackend: form.value.storageBackend,
      adminPath: form.value.adminPath,
      password: form.value.password,
      siteDomain: form.value.siteDomain.trim() || undefined
    });
    sessionStorage.removeItem(STORAGE_KEY);
    window.location.href = '/';
  } catch (e: unknown) {
    err.value = (e as Error).message || '提交失败';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="wizard">
    <div class="head">
      <h2>初始化设置</h2>
      <span class="muted">第 {{ step + 1 }} / 6 步 · {{ STEP_TITLES[step] }}</span>
    </div>

    <div class="card">
      <!-- 1 部署方式 -->
      <div v-if="step === 0" class="col">
        <label class="opt" :class="{ sel: form.deployment === 'server' }">
          <input type="radio" value="server" v-model="form.deployment" />
          <div>
            <strong>服务器部署</strong>
            <p class="muted">数据与照片存放在服务器本地文件系统</p>
          </div>
        </label>
        <label class="opt" :class="{ sel: form.deployment === 'serverless' }">
          <input type="radio" value="serverless" v-model="form.deployment" />
          <div>
            <strong>serverless（如 Cloudflare）</strong>
            <p class="muted">存储使用对象存储 / KV / D1（需在平台侧预先绑定）</p>
          </div>
        </label>
      </div>

      <!-- 2 后台路径 -->
      <div v-if="step === 1" class="col">
        <label>管理后台访问路径</label>
        <input v-model="form.adminPath" placeholder="如 admin" @input="persist" />
        <p class="muted">须字母开头、不含 3 位纯数字段（避免与访客路由 /&lt;id&gt; 冲突）</p>
        <p v-if="adminPathErr" style="color: var(--red)">{{ adminPathErr }}</p>
      </div>

      <!-- 3 密码 -->
      <div v-if="step === 2" class="col">
        <label>后台密码</label>
        <input v-model="form.password" type="password" placeholder="设置登录密码" @input="persist" />
        <label>确认密码</label>
        <input v-model="form.password2" type="password" placeholder="再次输入" @input="persist" />
      </div>

      <!-- 4 存储位置 -->
      <div v-if="step === 3" class="col">
        <label>照片与数据存储位置</label>
        <template v-if="form.deployment === 'server'">
          <p>服务端本地文件系统（服务器部署唯一选项）</p>
        </template>
        <template v-else>
          <select v-model="form.storageBackend" @change="persist">
            <option value="d1">D1（推荐，SQL）</option>
            <option value="kv">KV</option>
            <option value="r2">R2 / 对象存储（存照片）</option>
            <option value="object">其他对象存储</option>
          </select>
          <p class="muted">⚠️ serverless 的存储后端需在平台侧预先绑定，此处仅做选择与记录。</p>
        </template>
      </div>

      <!-- 5 站点域名 -->
      <div v-if="step === 4" class="col">
        <label>站点域名（可选）</label>
        <input v-model="form.siteDomain" placeholder="如 cat.example.com（留空则用访问域名推断）" @input="persist" />
      </div>

      <!-- 6 快速导入 -->
      <div v-if="step === 5" class="col">
        <label>快速导入（可选）</label>
        <input type="file" accept=".zip" @change="onZipChange" />
        <p class="muted">上传此前导出的 ZIP，一键还原宠物数据 + 照片（不含后台配置）。</p>
        <p v-if="form.importZipName" style="color: var(--green)">
          已解析：{{ form.importZipName }}（{{ form.importData?.pets?.length ?? 0 }} 只宠物，{{ form.importPhotos.length }} 张照片）
        </p>
      </div>

      <p v-if="err" style="color: var(--red); margin-top: 10px">{{ err }}</p>
    </div>

    <div class="row">
      <button v-if="step > 0" class="ghost" @click="prev">上一步</button>
      <div class="spacer"></div>
      <button v-if="step < 5" @click="next">下一步</button>
      <button v-else :disabled="busy" @click="finish">{{ busy ? '提交中…' : '完成设置' }}</button>
    </div>
  </div>
</template>

<style scoped>
.wizard {
  padding: 24px 16px;
}
.head {
  margin-bottom: 14px;
}
.opt {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 12px;
  cursor: pointer;
}
.opt.sel {
  border-color: var(--brand);
  background: #fff7f0;
}
.opt input {
  width: auto;
  margin-top: 4px;
}
.opt p {
  margin: 4px 0 0;
}
</style>
