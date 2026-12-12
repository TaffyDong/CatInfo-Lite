<script setup lang="ts">
/**
 * 简易照片裁剪器：3:4 固定取景框，用户可拖动平移、滑杆/滚轮/按钮缩放，
 * 确认后按取景框实际可见区域裁剪为 3:4，压缩到 ≤1.5MB 的 jpeg 交给父组件上传。
 */
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue';
import { readFileAsDataURL, dataUrlToBase64 } from '../lib/util';

const props = defineProps<{ file: File }>();
const emit = defineEmits<{
  (e: 'confirm', payload: { base64: string; contentType: 'image/jpeg'; dataUrl: string }): void;
  (e: 'cancel'): void;
}>();

const MAX_BYTES = 1_500_000;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

const stage = ref<HTMLDivElement | null>(null);
const imgEl = ref<HTMLImageElement | null>(null);
const imgUrl = ref('');
const busy = ref(false);

const naturalW = ref(0);
const naturalH = ref(0);
const stageW = ref(0);
const stageH = ref(0);

const zoom = ref(1); // 1..4
const tx = ref(0); // 图片左上角相对取景框的 x 偏移（<=0）
const ty = ref(0);

const coverScale = computed(() => {
  if (!naturalW.value || !naturalH.value || !stageW.value || !stageH.value) return 1;
  return Math.max(stageW.value / naturalW.value, stageH.value / naturalH.value);
});
const effScale = computed(() => coverScale.value * zoom.value);
const renderedW = computed(() => naturalW.value * effScale.value);
const renderedH = computed(() => naturalH.value * effScale.value);

const imgStyle = computed(() => ({
  width: `${renderedW.value}px`,
  height: `${renderedH.value}px`,
  transform: `translate(${tx.value}px, ${ty.value}px)`
}));

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}
function clampTx(x: number) {
  return clamp(x, stageW.value - renderedW.value, 0);
}
function clampTy(y: number) {
  return clamp(y, stageH.value - renderedH.value, 0);
}
function centerImage() {
  tx.value = (stageW.value - renderedW.value) / 2;
  ty.value = (stageH.value - renderedH.value) / 2;
}

async function measure() {
  const st = stage.value;
  if (!st) return;
  const rect = st.getBoundingClientRect();
  stageW.value = rect.width;
  stageH.value = rect.height;
}

async function init() {
  imgUrl.value = await readFileAsDataURL(props.file);
  await nextTick();
  const im = imgEl.value;
  if (im) {
    await new Promise<void>((res) => {
      if (im.complete && im.naturalWidth) return res();
      im.onload = () => res();
      im.onerror = () => res();
    });
    naturalW.value = im.naturalWidth;
    naturalH.value = im.naturalHeight;
  }
  await measure();
  zoom.value = 1;
  centerImage();
}

function setZoom(next: number) {
  const nz = clamp(next, MIN_ZOOM, MAX_ZOOM);
  if (nz === zoom.value) return;
  // 以取景框中心为焦点缩放，避免缩放时跳动
  const cx = stageW.value / 2;
  const cy = stageH.value / 2;
  const oldEff = effScale.value;
  const srcX = oldEff ? (cx - tx.value) / oldEff : 0;
  const srcY = oldEff ? (cy - ty.value) / oldEff : 0;
  zoom.value = nz;
  const newEff = effScale.value;
  tx.value = clampTx(cx - srcX * newEff);
  ty.value = clampTy(cy - srcY * newEff);
}
function zoomBy(delta: number) {
  setZoom(zoom.value + delta);
}
function onWheel(e: WheelEvent) {
  setZoom(zoom.value * Math.exp(-e.deltaY * 0.0015));
}

let dragging = false;
let lastX = 0;
let lastY = 0;
function onDown(e: PointerEvent) {
  if (busy.value) return;
  dragging = true;
  lastX = e.clientX;
  lastY = e.clientY;
  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
}
function onMove(e: PointerEvent) {
  if (!dragging) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;
  tx.value = clampTx(tx.value + dx);
  ty.value = clampTy(ty.value + dy);
}
function onUp(e: PointerEvent) {
  dragging = false;
  (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
}

async function confirm() {
  const im = imgEl.value;
  if (!im || busy.value) return;
  busy.value = true;
  try {
    const eff = effScale.value;
    const sx = (0 - tx.value) / eff;
    const sy = (0 - ty.value) / eff;
    const sw = stageW.value / eff;
    const sh = stageH.value / eff;
    const outH = Math.min(Math.round(sh), 1440);
    const outW = Math.round((outH * 3) / 4);
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建画布');
    ctx.drawImage(im, sx, sy, sw, sh, 0, 0, outW, outH);
    let quality = 0.85;
    let out = canvas.toDataURL('image/jpeg', quality);
    let base64 = dataUrlToBase64(out);
    while (base64.length * 0.75 > MAX_BYTES && quality > 0.4) {
      quality -= 0.1;
      out = canvas.toDataURL('image/jpeg', quality);
      base64 = dataUrlToBase64(out);
    }
    emit('confirm', { base64, contentType: 'image/jpeg', dataUrl: out });
  } catch (e) {
    window.alert((e as Error).message || '裁剪失败');
    busy.value = false;
  }
}

function onResize() {
  measure().then(() => {
    tx.value = clampTx(tx.value);
    ty.value = clampTy(ty.value);
  });
}

onMounted(() => {
  init();
  window.addEventListener('resize', onResize);
});
onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize);
});
</script>

<template>
  <div class="crop-overlay" @click.self="emit('cancel')">
    <div class="crop-panel">
      <div class="crop-head">
        <span>调整照片</span>
        <span class="crop-tip">拖动移动 · 滑杆/滚轮缩放</span>
      </div>
      <div
        ref="stage"
        class="crop-stage"
        @pointerdown="onDown"
        @pointermove="onMove"
        @pointerup="onUp"
        @pointercancel="onUp"
        @wheel.prevent="onWheel"
      >
        <img
          v-if="imgUrl"
          ref="imgEl"
          :src="imgUrl"
          class="crop-img"
          :style="imgStyle"
          draggable="false"
          alt="待裁剪照片"
        />
        <div class="crop-grid">
          <span class="g-v g1"></span><span class="g-v g2"></span>
          <span class="g-h g1"></span><span class="g-h g2"></span>
        </div>
      </div>
      <div class="crop-zoom">
        <button type="button" class="zbtn" @click="zoomBy(-0.25)" aria-label="缩小">−</button>
        <input
          type="range"
          :min="MIN_ZOOM"
          :max="MAX_ZOOM"
          step="0.01"
          :value="zoom"
          @input="setZoom(Number(($event.target as HTMLInputElement).value))"
          class="zrange"
        />
        <button type="button" class="zbtn" @click="zoomBy(0.25)" aria-label="放大">＋</button>
      </div>
      <div class="crop-actions">
        <button type="button" class="ghost" :disabled="busy" @click="emit('cancel')">取消</button>
        <button type="button" :disabled="busy" @click="confirm">{{ busy ? '处理中…' : '确认裁剪' }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.crop-overlay {
  position: fixed;
  inset: 0;
  z-index: 100;
  background: rgba(0, 0, 0, 0.72);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
.crop-panel {
  background: #fff;
  border-radius: 14px;
  padding: 14px;
  width: min(92vw, 380px);
  max-height: 92vh;
  overflow: auto;
  box-shadow: 0 12px 48px rgba(0, 0, 0, 0.35);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.crop-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  font-weight: 600;
  font-size: 15px;
}
.crop-tip {
  font-weight: 400;
  font-size: 12px;
  color: var(--muted, #888);
}
.crop-stage {
  position: relative;
  width: min(80vw, 320px);
  aspect-ratio: 3 / 4;
  align-self: center;
  overflow: hidden;
  border-radius: 10px;
  background: #111;
  touch-action: none;
  user-select: none;
  cursor: grab;
}
.crop-stage:active {
  cursor: grabbing;
}
.crop-img {
  position: absolute;
  left: 0;
  top: 0;
  transform-origin: top left;
  will-change: transform;
  pointer-events: none;
}
.crop-grid {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.crop-grid .g-v,
.crop-grid .g-h {
  position: absolute;
  background: rgba(255, 255, 255, 0.5);
}
.crop-grid .g-v {
  top: 0;
  bottom: 0;
  width: 1px;
}
.crop-grid .g-h {
  left: 0;
  right: 0;
  height: 1px;
}
.crop-grid .g-v.g1 { left: 33.33%; }
.crop-grid .g-v.g2 { left: 66.66%; }
.crop-grid .g-h.g1 { top: 33.33%; }
.crop-grid .g-h.g2 { top: 66.66%; }
.crop-zoom {
  display: flex;
  align-items: center;
  gap: 10px;
}
.crop-zoom .zrange {
  flex: 1;
}
.crop-zoom .zbtn {
  width: 36px;
  height: 36px;
  border-radius: 8px;
  border: 1px solid var(--line, #ddd);
  background: #f7f7f7;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}
.crop-actions {
  display: flex;
  gap: 10px;
  justify-content: flex-end;
  margin-top: 2px;
}
</style>
