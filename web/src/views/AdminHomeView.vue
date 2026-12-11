<script setup lang="ts">
import { ref, reactive, onMounted, computed } from 'vue';
import { useRouter } from 'vue-router';
import { SLOGAN_MAX_LENGTH } from '@catinfo/shared';
import { api, fetchQrBlob, getToken, setToken, clearToken, ApiError } from '../lib/api';
import { applySite, homeImageUrl, refreshTitle } from '../lib/site';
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
const newPet = ref({ species: 'cat' as 'cat' | 'dog', name: '', id: '', sex: '' as '' | 'male' | 'female' });
const newErr = ref('');

// 二维码弹窗
const qrUrl = ref('');
const qrPet = ref('');
// 导出说明
const showExport = ref(false);

// —— 站点设置 ——
const showSettings = ref(false);
const st = reactive({ siteName: '', themeColor: '#f4a261', slogan: '' });
const stErr = ref('');
const stBusy = ref(false);
const sloganMax = SLOGAN_MAX_LENGTH;
const sloganLen = computed(() => Array.from(st.slogan).length);
const sloganOver = computed(() => sloganLen.value > sloganMax);
const presets = ['#f4a261', '#e76f51', '#2a9d8f', '#457b9d', '#8e44ad', '#e63946', '#d4a017', '#333333'];
const homePreview = ref('');
const homeErr = ref('');
const homeBusy = ref(false);
const pendingHomeFile = ref<File | null>(null);

async function openSettings() {
  stErr.value = '';
  try {
    const s = await api.adminSettings();
    st.siteName = s.siteName;
    st.themeColor = s.themeColor;
    st.slogan = s.slogan;
    homePreview.value = s.hasHomeImage ? homeImageUrl() : '';
    pendingHomeFile.value = null;
    homeErr.value = '';
    showSettings.value = true;
  } catch (e) {
    showToast((e as Error).message || '读取站点设置失败', 'error');
  }
}

async function saveSettings() {
  stErr.value = '';
  if (!st.siteName.trim()) {
    stErr.value = '站点名称不能为空';
    return;
  }
  if (sloganOver.value) {
    stErr.value = `主页标语不能超过 ${sloganMax} 个字符`;
    return;
  }
  stBusy.value = true;
  try {
    const r = await api.saveSettings({
      siteName: st.siteName.trim(),
      themeColor: st.themeColor,
      slogan: st.slogan
    });
    applySite(r);
    refreshTitle('管理后台');
    showToast('站点设置已保存', 'success');
    showSettings.value = false;
  } catch (e) {
    stErr.value = (e as Error).message || '保存失败';
  } finally {
    stBusy.value = false;
  }
}

function pickPreset(c: string) {
  st.themeColor = c;
}

function onHomeFile(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  homeErr.value = '';
  if (!['image/jpeg', 'image/png'].includes(file.type)) {
    homeErr.value = '仅支持 jpg / png 图片';
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    homeErr.value = '图片大小不能超过 5MB';
    return;
  }
  if (homePreview.value.startsWith('blob:')) URL.revokeObjectURL(homePreview.value);
  homePreview.value = URL.createObjectURL(file);
  pendingHomeFile.value = file;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.slice(result.indexOf(',') + 1) : result);
    };
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

async function uploadHome() {
  if (!pendingHomeFile.value) {
    homeErr.value = '请先选择图片';
    return;
  }
  homeBusy.value = true;
  homeErr.value = '';
  try {
    const file = pendingHomeFile.value;
    const base64 = await fileToBase64(file);
    const r = await api.uploadHomeImage(base64, file.type);
    applySite(r);
    homePreview.value = homeImageUrl();
    pendingHomeFile.value = null;
    showToast('主页图片已更新', 'success');
  } catch (e) {
    homeErr.value = (e as Error).message || '上传失败';
  } finally {
    homeBusy.value = false;
  }
}

async function removeHome() {
  homeBusy.value = true;
  homeErr.value = '';
  try {
    const r = await api.deleteHomeImage();
    applySite(r);
    homePreview.value = '';
    pendingHomeFile.value = null;
    showToast('已恢复默认主页', 'success');
  } catch (e) {
    homeErr.value = (e as Error).message || '操作失败';
  } finally {
    homeBusy.value = false;
  }
}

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
  if (!newPet.value.sex) {
    newErr.value = '请选择性别';
    return;
  }
  const rawId = newPet.value.id.trim();
  if (rawId !== '' && rawId.padStart(3, '0') === '000') {
    newErr.value = 'id 000 为系统保留，不可使用';
    return;
  }
  busy.value = true;
  try {
    const r = await api.createPet({
      species: newPet.value.species,
      sex: newPet.value.sex,
      name: newPet.value.name.trim(),
      id: newPet.value.id.trim() || undefined
    });
    const pet = (r as { pet: { id: string } }).pet;
    showNew.value = false;
    newPet.value = { species: 'cat', name: '', id: '', sex: '' };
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
        <button class="small ghost" @click="openSettings">⚙ 站点设置</button>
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
          <label>性别（创建后不可改）</label>
          <div class="row" style="gap: 20px">
            <label class="row" style="gap: 4px"><input type="radio" value="male" v-model="newPet.sex" style="width: auto" /> 公 ♂</label>
            <label class="row" style="gap: 4px"><input type="radio" value="female" v-model="newPet.sex" style="width: auto" /> 母 ♀</label>
          </div>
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
        <p class="muted mt"><strong>服务器部署：</strong>在 <strong>data 数据目录</strong>（默认 <code>&lt;repo&gt;/data</code>，可用环境变量 <code>CATINFO_DATA_DIR</code> 覆盖）下创建同名的一对 <code>&lt;uuid&gt;.json</code>（文件）与 <code>&lt;uuid&gt;/</code>（文件夹），然后访问 <code>https://域名/&lt;uuid&gt;</code> 即触发导出（JSON 写入文件、ZIP（含图片）写入文件夹）。</p>
        <p class="muted mt"><strong>serverless 部署：</strong>在平台配置名为 <code>&lt;uuid&gt;</code> 的环境变量，访问 <code>https://域名/&lt;uuid&gt;</code> 直接下载 ZIP。</p>
        <p class="muted mt">⚠️ 导出含全部数据（含未公开联系方式），<code>&lt;uuid&gt;</code> 等同密钥，请保密。</p>
        <div class="center mt"><button @click="showExport = false">知道了</button></div>
      </div>
    </div>

    <!-- 站点设置 -->
    <div v-if="showSettings" class="overlay" @click.self="showSettings = false">
      <div class="modal col settings-modal">
        <h3>站点设置</h3>

        <div class="field">
          <label>站点名称</label>
          <input v-model="st.siteName" maxlength="40" placeholder="如 catinfo lite" />
          <p class="muted">用于浏览器标题与主页显示，默认「catinfo lite」。</p>
        </div>

        <div class="field">
          <label>主题色</label>
          <div class="swatches">
            <button
              v-for="c in presets"
              :key="c"
              type="button"
              class="swatch"
              :class="{ sel: st.themeColor.toLowerCase() === c.toLowerCase() }"
              :style="{ background: c }"
              @click="pickPreset(c)"
            ></button>
          </div>
          <div class="row">
            <input type="color" v-model="st.themeColor" class="color-input" />
            <input v-model="st.themeColor" maxlength="7" placeholder="#f4a261" />
          </div>
          <p class="muted">保存后全站立即生效（含浏览器地址栏 theme-color）。</p>
        </div>

        <div class="field">
          <label>主页标语</label>
          <input v-model="st.slogan" placeholder="留空使用默认：每只毛孩子都有一张专属身份证" />
          <p class="muted" :style="sloganOver ? 'color: var(--red)' : ''">
            {{ sloganLen }} / {{ sloganMax }}{{ sloganOver ? '（超出上限）' : '' }}
          </p>
        </div>

        <div class="field">
          <label>主页图片（jpg / png，≤ 5MB；未设置时使用默认）</label>
          <div v-if="homePreview" class="home-preview">
            <img :src="homePreview" alt="主页图片预览" />
          </div>
          <input type="file" accept="image/jpeg,image/png" @change="onHomeFile" />
          <p v-if="homeErr" style="color: var(--red)">{{ homeErr }}</p>
          <div class="row">
            <button class="small ghost" :disabled="homeBusy || !pendingHomeFile" @click="uploadHome">
              {{ homeBusy ? '处理中…' : '上传图片' }}
            </button>
            <button class="small danger" :disabled="homeBusy || !homePreview" @click="removeHome">恢复默认/移除</button>
          </div>
        </div>

        <p v-if="stErr" style="color: var(--red)">{{ stErr }}</p>
        <div class="row">
          <button class="ghost" @click="showSettings = false">取消</button>
          <div class="spacer"></div>
          <button :disabled="stBusy" @click="saveSettings">{{ stBusy ? '保存中…' : '保存' }}</button>
        </div>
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
.settings-modal {
  max-width: 420px;
  max-height: 86vh;
  overflow-y: auto;
}
.swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.swatch {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: 2px solid transparent;
  padding: 0;
}
.swatch.sel {
  border-color: #333;
  box-shadow: 0 0 0 2px #fff inset;
}
.color-input {
  width: 48px;
  height: 38px;
  padding: 2px;
  flex: none;
}
.home-preview img {
  max-width: 100%;
  max-height: 160px;
  border-radius: 8px;
  display: block;
  margin-bottom: 8px;
}
</style>
