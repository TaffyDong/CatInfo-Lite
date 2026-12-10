<script setup lang="ts">
import { ref, nextTick, onBeforeUnmount, computed } from 'vue';
import { useRouter } from 'vue-router';
import jsQR from 'jsqr';
import { api } from '../lib/api';
import { site, homeImageUrl } from '../lib/site';

const router = useRouter();
const idInput = ref('');
const errorMsg = ref('');
const modal = ref(false);
const busy = ref(false);
const heroImage = computed(() => homeImageUrl());

// —— 后台入口弹窗（首页输入 000 触发） ——
const adminModal = ref(false);
const adminPath = ref('');
const adminErr = ref('');
const adminInputRef = ref<HTMLInputElement | null>(null);

// —— 扫码相关状态 ——
const scanning = ref(false);
const scanError = ref('');
const videoRef = ref<HTMLVideoElement | null>(null);
const canvasRef = ref<HTMLCanvasElement | null>(null);
let stream: MediaStream | null = null;
let rafId = 0;

function showError(msg: string) {
  errorMsg.value = msg;
  modal.value = true;
}

// —— 后台入口弹窗 ——
function openAdminModal() {
  adminPath.value = '';
  adminErr.value = '';
  adminModal.value = true;
  void nextTick(() => adminInputRef.value?.focus());
}

function closeAdminModal() {
  adminModal.value = false;
  adminPath.value = '';
  adminErr.value = '';
}

function gotoAdmin() {
  const path = adminPath.value.trim().replace(/^\/+|\/+$/g, '');
  if (path === '') {
    adminErr.value = '请输入路径';
    return;
  }
  closeAdminModal();
  router.push('/' + path);
}

async function submit() {
  const raw = idInput.value.trim();
  if (raw === '') {
    showError('请输入宠物 id');
    return;
  }
  if (!/^\d{1,3}$/.test(raw)) {
    showError('id 必须是 1~3 位数字');
    return;
  }
  const padded = raw.padStart(3, '0');
  if (padded === '000') {
    openAdminModal();
    return;
  }
  busy.value = true;
  try {
    await api.publicPet(padded);
    router.push('/' + padded);
  } catch (e: unknown) {
    const status = (e as { status?: number }).status;
    if (status === 404) showError('未找到该宠物');
    else showError((e as Error).message || '查询失败');
  } finally {
    busy.value = false;
  }
}

/** 从二维码文本中解析宠物 id：支持纯 id 或 URL 末段为 id 两种形式。 */
function extractPetId(text: string): string | null {
  const raw = text.trim();
  if (!raw) return null;
  // 形式一：纯数字 id
  if (/^\d{1,3}$/.test(raw)) return raw.padStart(3, '0');
  // 形式二：完整 URL（本系统二维码即为此形式），取末段
  try {
    const u = new URL(raw, window.location.origin);
    const seg = u.pathname.split('/').filter(Boolean).pop() || '';
    if (/^\d{1,3}$/.test(seg)) return seg.padStart(3, '0');
  } catch {
    /* 不是合法 URL，走兜底 */
  }
  // 兜底：末尾的 1~3 位数字
  const m = raw.match(/(\d{1,3})\/?$/);
  return m ? m[1].padStart(3, '0') : null;
}

async function startScan() {
  scanError.value = '';
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    scanError.value = '当前浏览器或环境不支持摄像头调用（需通过 HTTPS 访问并使用现代浏览器）。';
    scanning.value = true;
    return;
  }
  scanning.value = true;
  await nextTick();
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false
    });
    const v = videoRef.value;
    if (!v) return;
    v.srcObject = stream;
    await v.play();
    rafId = requestAnimationFrame(tick);
  } catch (e) {
    const name = (e as DOMException)?.name;
    if (name === 'NotAllowedError') scanError.value = '摄像头权限被拒绝，请在浏览器中允许后重试。';
    else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') scanError.value = '未检测到可用摄像头。';
    else if (name === 'NotReadableError') scanError.value = '摄像头被其他程序占用，请关闭后重试。';
    else scanError.value = '无法访问摄像头：' + ((e as Error).message || String(e));
  }
}

function tick() {
  if (!scanning.value) return;
  const v = videoRef.value;
  const c = canvasRef.value;
  if (v && c && v.readyState === v.HAVE_ENOUGH_DATA) {
    const w = v.videoWidth;
    const h = v.videoHeight;
    if (w && h) {
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(v, 0, 0, w, h);
        const img = ctx.getImageData(0, 0, w, h);
        const code = jsQR(img.data, w, h, { inversionAttempts: 'dontInvert' });
        if (code && code.data) {
          const id = extractPetId(code.data);
          if (id) {
            void handleDecoded(id);
            return;
          }
        }
      }
    }
  }
  rafId = requestAnimationFrame(tick);
}

async function handleDecoded(id: string) {
  stopScan();
  scanning.value = false;
  busy.value = true;
  try {
    await api.publicPet(id);
    router.push('/' + id);
  } catch (e: unknown) {
    const status = (e as { status?: number }).status;
    if (status === 404) showError(`二维码指向的宠物（id ${id}）不存在`);
    else showError((e as Error).message || '查询失败');
  } finally {
    busy.value = false;
  }
}

function stopScan() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }
  const v = videoRef.value;
  if (v) v.srcObject = null;
}

function cancelScan() {
  stopScan();
  scanning.value = false;
  scanError.value = '';
}

onBeforeUnmount(() => {
  stopScan();
});
</script>

<template>
  <div class="home">
    <div class="hero">
      <img v-if="site.hasHomeImage" :src="heroImage" alt="主页图片" class="hero-img" />
      <div v-else class="paw">🐾</div>
      <h1>{{ site.siteName }}</h1>
      <p class="muted">{{ site.slogan }}</p>
    </div>

    <div class="search card">
      <input
        v-model="idInput"
        inputmode="numeric"
        maxlength="3"
        placeholder="输入宠物 id（1~3 位数字）"
        @keyup.enter="submit"
      />
      <button :disabled="busy" @click="submit">{{ busy ? '查询中…' : '提交' }}</button>
    </div>

    <div class="scan-entry">
      <button class="ghost scan-btn" @click="startScan">📷 扫码进入宠物主页</button>
    </div>

    <div v-if="modal" class="overlay" @click.self="modal = false">
      <div class="modal center">
        <p style="font-size: 16px; margin: 8px 0 18px">{{ errorMsg }}</p>
        <button @click="modal = false">知道了</button>
      </div>
    </div>

    <!-- 后台入口弹窗 -->
    <div v-if="adminModal" class="overlay" @click.self="closeAdminModal">
      <div class="modal center admin-modal">
        <h3>进入管理后台</h3>
        <p class="muted" style="margin: 8px 0 12px">请输入后台访问路径</p>
        <div class="field" style="text-align: left">
          <input
            ref="adminInputRef"
            v-model="adminPath"
            placeholder="后台路径"
            @keyup.enter="gotoAdmin"
          />
        </div>
        <p v-if="adminErr" style="color: var(--red); margin-top: 8px">{{ adminErr }}</p>
        <div class="row" style="justify-content: flex-end; margin-top: 14px">
          <button class="ghost" @click="closeAdminModal">取消</button>
          <button @click="gotoAdmin">进入</button>
        </div>
      </div>
    </div>

    <!-- 扫码弹窗 -->
    <div v-if="scanning" class="overlay" @click.self="cancelScan">
      <div class="modal center scan-modal">
        <h3>扫描宠物二维码</h3>
        <p class="muted" style="margin: 6px 0 10px">将二维码对准摄像头，识别成功后将自动进入宠物主页</p>
        <div class="video-wrap">
          <video ref="videoRef" playsinline muted autoplay></video>
          <div class="scan-frame"></div>
        </div>
        <p v-if="scanError" class="scan-error">{{ scanError }}</p>
        <div class="row" style="justify-content: center; margin-top: 12px">
          <button class="ghost" @click="cancelScan">取消</button>
        </div>
        <canvas ref="canvasRef" class="hidden"></canvas>
      </div>
    </div>
  </div>
</template>

<style scoped>
.home {
  padding: 40px 20px;
}
.hero {
  text-align: center;
  margin: 30px 0 36px;
}
.hero h1 {
  font-size: 26px;
  margin-top: 10px;
}
.hero-img {
  width: 100%;
  max-height: 220px;
  object-fit: cover;
  border-radius: 12px;
  display: block;
}
.paw {
  font-size: 52px;
}
.search {
  display: flex;
  gap: 10px;
  align-items: stretch;
}
.search input {
  flex: 1;
}
.search button {
  white-space: nowrap;
}
.scan-entry {
  margin-top: 4px;
  text-align: center;
}
.scan-btn {
  width: 100%;
}
.scan-modal {
  max-width: 420px;
}
.video-wrap {
  position: relative;
  width: 100%;
  aspect-ratio: 1 / 1;
  background: #000;
  border-radius: 12px;
  overflow: hidden;
}
.video-wrap video {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.scan-frame {
  position: absolute;
  inset: 15%;
  border: 3px solid rgba(var(--brand-rgb), 0.9);
  border-radius: 12px;
  box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.25);
  pointer-events: none;
}
.scan-error {
  color: var(--red);
  font-size: 14px;
  margin-top: 10px;
}
.admin-modal {
  max-width: 360px;
}
</style>
