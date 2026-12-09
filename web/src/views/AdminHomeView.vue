<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { api, fetchQrBlob, getToken, setToken, clearToken, ApiError } from '../lib/api';
import { showToast } from '../lib/toast';

const router = useRouter();

const authed = ref(Boolean(getToken()));
const password = ref('');
const loginErr = ref('');
const busy = ref(false);

const pets = ref<{ id: string; name: string }[]>([]);
const listErr = ref('');

// 搜索：按宠物姓名或 id 过滤列表
const search = ref('');
const filteredPets = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return pets.value;
  return pets.value.filter((p) => p.name.toLowerCase().includes(q) || p.id.includes(q));
});

// 新建
const showNew = ref(false);
const newPet = ref({ species: 'cat' as 'cat' | 'dog', name: '', id: '' });
const newErr = ref('');

// 二维码弹窗
const qrUrl = ref('');
const qrPet = ref('');
// 导出说明
const showExport = ref(false);

async function loadList() {
  listErr.value = '';
  try {
    const r = await api.listPets();
    pets.value = r.pets;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      authed.value = false;
      clearToken();
    } else {
      listErr.value = (e as Error).message;
    }
  }
}

onMounted(() => {
  if (authed.value) loadList();
});

async function login() {
  loginErr.value = '';
  if (!password.value) {
    loginErr.value = '请输入密码';
    return;
  }
  busy.value = true;
  try {
    const r = await api.login(password.value);
    setToken(r.token);
    authed.value = true;
    password.value = '';
    await loadList();
  } catch (e) {
    loginErr.value = (e as Error).message || '登录失败';
  } finally {
    busy.value = false;
  }
}
function logout() {
  clearToken();
  authed.value = false;
  pets.value = [];
}

function gotoEdit(id: string) {
  router.push(`/${(metaAdminPath()).replace(/^\/+|\/+$/g, '')}/pet/${id}`);
}
function gotoLost(id: string) {
  router.push(`/${(metaAdminPath()).replace(/^\/+|\/+$/g, '')}/lost/${id}`);
}
function metaAdminPath(): string {
  // 从当前路径推断后台根：/xxx 或 /xxx/pet/:id
  const seg = window.location.pathname.split('/').filter(Boolean)[0] || 'admin';
  return seg;
}

async function createPet() {
  newErr.value = '';
  busy.value = true;
  try {
    const r = await api.createPet({
      species: newPet.value.species,
      name: newPet.value.name.trim(),
      id: newPet.value.id.trim() || undefined
    });
    const pet = (r as { pet: { id: string } }).pet;
    showNew.value = false;
    newPet.value = { species: 'cat', name: '', id: '' };
    showToast('宠物已创建', 'success');
    gotoEdit(pet.id);
  } catch (e) {
    newErr.value = (e as Error).message || '新建失败';
    showToast(newErr.value, 'error');
  } finally {
    busy.value = false;
  }
}

async function renamePet(id: string, current: string) {
  const name = window.prompt('修改姓名', current);
  if (name === null) return;
  if (!name.trim()) return;
  try {
    await api.renamePet(id, name.trim());
    await loadList();
    showToast('已修改姓名', 'success');
  } catch (e) {
    showToast((e as Error).message, 'error');
  }
}

async function delPet(id: string, name: string) {
  if (!window.confirm(`确认删除「${name}」（id ${id}）？其照片与数据将被一并删除，不可恢复。`)) return;
  try {
    await api.deletePet(id);
    await loadList();
    showToast('已删除', 'success');
  } catch (e) {
    showToast((e as Error).message, 'error');
  }
}

async function cancelLost(id: string) {
  try {
    await api.clearLost(id);
    showToast('已取消走失标记', 'success');
    await loadList();
  } catch (e) {
    showToast((e as Error).message, 'error');
  }
}

async function showQr(id: string) {
  try {
    const blob = await fetchQrBlob(id);
    if (qrUrl.value) URL.revokeObjectURL(qrUrl.value);
    qrUrl.value = URL.createObjectURL(blob);
    qrPet.value = id;
  } catch (e) {
    showToast((e as Error).message, 'error');
  }
}
function downloadQr() {
  if (!qrUrl.value) return;
  const a = document.createElement('a');
  a.href = qrUrl.value;
  a.download = `catinfo-qr-${qrPet.value}.png`;
  a.click();
}
function printQr() {
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.write(`<html><head><title>二维码 ${qrPet.value}</title></head><body style="text-align:center;font-family:sans-serif"><h3>catinfo 二维码 · ${qrPet.value}</h3><img src="${qrUrl.value}" style="width:320px;height:320px" onload="window.print()"/></body></html>`);
  w.document.close();
}
</script>

<template>
  <div class="admin">
    <!-- 未登录 -->
    <div v-if="!authed" class="login card">
      <h2>管理后台登录</h2>
      <p class="muted">仅需密码</p>
      <input v-model="password" type="password" placeholder="请输入后台密码" @keyup.enter="login" />
      <p v-if="loginErr" style="color: var(--red)">{{ loginErr }}</p>
      <button :disabled="busy" @click="login">{{ busy ? '登录中…' : '登录' }}</button>
    </div>

    <!-- 已登录 -->
    <div v-else>
      <div class="head row">
        <h2>宠物列表</h2>
        <div class="spacer"></div>
        <button class="small ghost" @click="showExport = true">数据导出说明</button>
        <button class="small" @click="showNew = true">+ 新建</button>
        <button class="small ghost" @click="logout">退出</button>
      </div>

      <div v-if="pets.length" class="search-bar card">
        <input v-model="search" type="search" placeholder="搜索宠物姓名或 id" />
        <button v-if="search" class="small ghost" @click="search = ''">清除</button>
        <span class="muted count">{{ filteredPets.length }}/{{ pets.length }}</span>
      </div>

      <p v-if="listErr" style="color: var(--red)">{{ listErr }}</p>

      <div v-if="!pets.length" class="card center muted">还没有宠物，点击右上角「新建」开始。</div>
      <div v-else-if="!filteredPets.length" class="card center muted">没有找到匹配「{{ search }}」的宠物。</div>

      <div v-for="p in filteredPets" :key="p.id" class="pet-row card">
        <div class="pet-main" @click="gotoEdit(p.id)">
          <strong>{{ p.name }}</strong>
          <span class="muted">#{{ p.id }}</span>
        </div>
        <div class="ops">
          <button class="small ghost" @click="renamePet(p.id, p.name)">改名</button>
          <button class="small ghost" @click="gotoLost(p.id)">标记走失</button>
          <button class="small ghost" @click="cancelLost(p.id)">取消走失</button>
          <button class="small ghost" @click="showQr(p.id)">二维码</button>
          <button class="small danger" @click="delPet(p.id, p.name)">删除</button>
        </div>
      </div>
    </div>

    <!-- 新建弹窗 -->
    <div v-if="showNew" class="overlay" @click.self="showNew = false">
      <div class="modal col">
        <h3>新建宠物</h3>
        <div class="field">
          <label>物种（创建后不可改）</label>
          <select v-model="newPet.species">
            <option value="cat">猫</option>
            <option value="dog">狗</option>
          </select>
        </div>
        <div class="field">
          <label>姓名</label>
          <input v-model="newPet.name" placeholder="宠物姓名" />
        </div>
        <div class="field">
          <label>id（3 位数字，可留空随机；000 保留不可用）</label>
          <input v-model="newPet.id" inputmode="numeric" maxlength="3" placeholder="留空则随机生成" />
        </div>
        <p v-if="newErr" style="color: var(--red)">{{ newErr }}</p>
        <div class="row">
          <button class="ghost" @click="showNew = false">取消</button>
          <div class="spacer"></div>
          <button :disabled="busy" @click="createPet">创建</button>
        </div>
      </div>
    </div>

    <!-- 二维码弹窗 -->
    <div v-if="qrUrl" class="overlay" @click.self="qrUrl = ''">
      <div class="modal center">
        <h3>二维码 · {{ qrPet }}</h3>
        <img :src="qrUrl" style="width: 240px; height: 240px; margin: 10px auto" />
        <div class="row" style="justify-content: center">
          <button class="small ghost" @click="downloadQr">下载</button>
          <button class="small ghost" @click="printQr">打印</button>
          <button class="small" @click="qrUrl = ''">关闭</button>
        </div>
      </div>
    </div>

    <!-- 导出说明 -->
    <div v-if="showExport" class="overlay" @click.self="showExport = false">
      <div class="modal">
        <h3>数据导出（免登录暗号）</h3>
        <p class="mt">数据导出不通过页面按钮，而是用「暗号」触发：</p>
        <p class="muted mt"><strong>服务器部署：</strong>在程序根目录创建同名的一对 <code>&lt;uuid&gt;.json</code>（文件）与 <code>&lt;uuid&gt;/</code>（文件夹），然后访问 <code>https://域名/&lt;uuid&gt;</code> 即触发导出（JSON 写入文件、ZIP（含图片）写入文件夹）。</p>
        <p class="muted mt"><strong>serverless 部署：</strong>在平台配置名为 <code>&lt;uuid&gt;</code> 的环境变量，访问 <code>https://域名/&lt;uuid&gt;</code> 直接下载 ZIP。</p>
        <p class="muted mt">⚠️ 导出含全部数据（含未公开联系方式），<code>&lt;uuid&gt;</code> 等同密钥，请保密。</p>
        <div class="center mt"><button @click="showExport = false">知道了</button></div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.admin {
  padding: 16px;
}
.login {
  margin-top: 60px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.head {
  margin-bottom: 12px;
}
.search-bar {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 10px 12px;
}
.search-bar input {
  flex: 1;
}
.search-bar .count {
  white-space: nowrap;
}
.pet-row {
  padding: 12px 14px;
}
.pet-main {
  display: flex;
  gap: 10px;
  align-items: baseline;
  cursor: pointer;
  margin-bottom: 10px;
}
.ops {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
</style>
