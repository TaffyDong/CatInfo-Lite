<script setup lang="ts">
import { ref, reactive, computed, onMounted, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { validateDewormingValidity, validateVaccinationValidity, computeGestation } from '@catinfo/shared';
import type { DewormingRecord, VaccinationRecord } from '@catinfo/shared';
import { api } from '../lib/api';
import PhotoCropper from '../components/PhotoCropper.vue';
import { showToast } from '../lib/toast';
import jsQR from 'jsqr';

const route = useRoute();
const router = useRouter();
const id = String(route.params.id);

const pet = ref<any>(null);
const err = ref('');
const busy = ref(false);
const cropFile = ref<File | null>(null);
const showCropper = ref(false);

function adminBase(): string {
  return '/' + (window.location.pathname.split('/').filter(Boolean)[0] || 'admin');
}

async function reload() {
  const r = await api.getPet(id);
  pet.value = (r as { pet: any }).pet;
}

onMounted(async () => {
  try {
    await reload();
    initForms();
  } catch (e) {
    err.value = (e as Error).message || '加载失败';
  }
});

// ---- 各表单 ----
const photoPreview = ref('');
const birth = reactive({ year: 2020, month: 1, estimated: false });
const neuter = reactive({ neutered: false, year: 2020, month: 1, hospital: '' });

const reproduction = reactive({
  status: 'unknown' as 'sterilized' | 'intact' | 'pregnant' | 'unknown',
  year: 2020,
  month: 1,
  hospital: '',
  birthCount: '' as number | '',
  birthCountEstimated: false,
  pregnancyDate: '',
  pregnancyDateEstimated: false
});

const isFemalePet = computed(() => pet.value?.species === 'cat' && pet.value?.sex === 'female');
const gestationPreview = computed(() => {
  if (reproduction.status === 'pregnant' && reproduction.pregnancyDate) {
    try {
      return computeGestation(reproduction.pregnancyDate, new Date().toISOString().slice(0, 10)).text;
    } catch {
      return '';
    }
  }
  return '';
});

const dewInternal = reactive(emptyDew('internal'));
const dewExternal = reactive(emptyDew('external'));

const vacRabies = reactive(emptyVac());
const vacTripleVersion = ref<number | null>(null);
const vacTriple = reactive(emptyVac());

const contact = reactive({
  phone: '',
  qq: '',
  wechatPayload: '',
  daily: { phone: false, qq: false, wechat: false },
  lost: { phone: false, qq: false, wechat: false }
});
const wechatDecodeErr = ref('');

function emptyDrug() {
  return { name: '', tradeName: '', manufacturer: '', drugCode: '', batchNo: '' };
}
function emptyValidity(def: number, unit: 'month' | 'day' | 'year' = 'month') {
  return { value: def, unit: unit as 'month' | 'day' | 'year' };
}
function emptyDew(kind: 'internal' | 'external') {
  return {
    kind,
    combo: false,
    date: new Date().toISOString().slice(0, 10),
    drug: emptyDrug(),
    validity: emptyValidity(kind === 'internal' ? 3 : 1, 'month')
  };
}
function emptyVac() {
  return {
    date: new Date().toISOString().slice(0, 10),
    drug: emptyDrug(),
    validity: emptyValidity(1, 'year')
  };
}

const hasRabiesRecords = computed(() => (pet.value?.vaccinations?.rabies?.length ?? 0) > 0);
const hasTripleRecords = computed(
  () => (pet.value?.vaccinations?.triple?.records?.length ?? 0) > 0
);

function latestByDate<T extends { date: string }>(records: T[]): T | undefined {
  let best: T | undefined;
  for (const r of records) if (best === undefined || r.date > best.date) best = r;
  return best;
}

const latestDewInternal = computed(() =>
  latestByDate(((pet.value?.deworming ?? []) as any[]).filter((r: any) => r.kind === 'internal'))
);
const latestDewExternal = computed(() =>
  latestByDate(((pet.value?.deworming ?? []) as any[]).filter((r: any) => r.kind === 'external'))
);
// 组合驱虫（内外同驱）里日期最新的内驱记录
const latestComboInternal = computed(() =>
  latestByDate(
    ((pet.value?.deworming ?? []) as any[]).filter((r: any) => r.kind === 'internal' && r.combo === true)
  )
);
const hasInternalDew = computed(() => !!latestDewInternal.value);
const hasExternalDew = computed(() => !!latestDewExternal.value);
const latestRabiesRec = computed(() => latestByDate((pet.value?.vaccinations?.rabies ?? []) as any[]));
const latestTripleRec = computed(() =>
  latestByDate((pet.value?.vaccinations?.triple?.records ?? []) as any[])
);
function fillDewForm(target: any, rec: any) {
  target.kind = rec.kind;
  target.combo = !!rec.combo;
  target.date = rec.date;
  Object.assign(target.drug, rec.drug);
  target.validity.value = rec.validity.value;
  target.validity.unit = rec.validity.unit;
}
function fillVacForm(target: any, rec: any) {
  target.date = rec.date;
  Object.assign(target.drug, rec.drug);
  target.validity.value = rec.validity.value;
  target.validity.unit = rec.validity.unit;
}

function initForms() {
  const p = pet.value;
  if (!p) return;
  if (p.birth) {
    birth.year = p.birth.year;
    birth.month = p.birth.month;
    birth.estimated = !!p.birth.estimated;
  }
  if (p.neutered?.neutered) {
    neuter.neutered = true;
    neuter.year = p.neutered.date?.year ?? 2020;
    neuter.month = p.neutered.date?.month ?? 1;
    neuter.hospital = p.neutered.hospital ?? '';
  }
  const rp = p.reproduction;
  if (rp) {
    reproduction.status = rp.status;
    if (rp.neuterDate) {
      reproduction.year = rp.neuterDate.year;
      reproduction.month = rp.neuterDate.month;
    }
    reproduction.hospital = rp.neuterHospital ?? '';
    reproduction.birthCount = rp.birthCount ?? '';
    reproduction.birthCountEstimated = !!rp.birthCountEstimated;
    reproduction.pregnancyDate = rp.pregnancyDate ?? '';
    reproduction.pregnancyDateEstimated = !!rp.pregnancyDateEstimated;
  }
  const c = p.contact;
  if (c) {
    contact.phone = c.phone?.value ?? '';
    contact.qq = c.qq?.value ?? '';
    contact.wechatPayload = c.wechat?.value ?? '';
    contact.daily.phone = !!c.phone?.dailyPublic;
    contact.daily.qq = !!c.qq?.dailyPublic;
    contact.daily.wechat = !!c.wechat?.dailyPublic;
    contact.lost.phone = !!c.phone?.lostPublic;
    contact.lost.qq = !!c.qq?.lostPublic;
    contact.lost.wechat = !!c.wechat?.lostPublic;
  }
  if (p.vaccinations?.triple) vacTripleVersion.value = p.vaccinations.triple.version;

  // 用「日期最新」的历史记录回填表单：加载即显示上次记录，保存即覆盖（驱虫按 kind 替换）
  const dew: any[] = Array.isArray(p.deworming) ? p.deworming : [];
  const di = latestByDate(dew.filter((r) => r.kind === 'internal'));
  if (di) fillDewForm(dewInternal, di);
  const de = latestByDate(dew.filter((r) => r.kind === 'external'));
  if (de) fillDewForm(dewExternal, de);
  const rab = latestByDate((p.vaccinations?.rabies ?? []) as any[]);
  if (rab) fillVacForm(vacRabies, rab);
  const trp = latestByDate((p.vaccinations?.triple?.records ?? []) as any[]);
  if (trp) fillVacForm(vacTriple, trp);
}

// ---- 照片 ----
function onPhoto(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  err.value = '';
  if (!/^image\/(jpeg|png)$/.test(file.type)) {
    showToast('请选择 jpg 或 png 图片', 'error');
    return;
  }
  cropFile.value = file;
  showCropper.value = true;
}

async function onCropConfirm(payload: { base64: string; contentType: 'image/jpeg'; dataUrl: string }) {
  showCropper.value = false;
  busy.value = true;
  try {
    photoPreview.value = payload.dataUrl;
    await api.uploadPhoto(id, payload.base64, payload.contentType);
    await reload();
    showToast('照片已保存，档案已建档完成', 'success');
  } catch (e) {
    showToast((e as Error).message || '上传失败', 'error');
  } finally {
    busy.value = false;
    cropFile.value = null;
  }
}

function onCropCancel() {
  showCropper.value = false;
  cropFile.value = null;
}

// ---- 保存各分块 ----
async function saveBirth() {
  err.value = '';
  try {
    await api.setBirth(id, { year: birth.year, month: birth.month, estimated: birth.estimated });
    await reload();
    showToast('出生日期已保存', 'success');
  } catch (e) {
    showToast((e as Error).message, 'error');
  }
}
async function saveNeuter() {
  err.value = '';
  try {
    if (neuter.neutered) {
      await api.setNeuter(id, { neutered: true, date: { year: neuter.year, month: neuter.month }, hospital: neuter.hospital });
    } else {
      await api.setNeuter(id, { neutered: false });
    }
    await reload();
    showToast('绝育信息已保存', 'success');
  } catch (e) {
    showToast((e as Error).message, 'error');
  }
}

// ---- 母猫怀孕状态 ----
async function saveReproduction() {
  err.value = '';
  const status = reproduction.status;
  const body: any = { status };
  if (status === 'sterilized') {
    body.neuterDate = { year: Number(reproduction.year), month: Number(reproduction.month) };
    body.neuterHospital = reproduction.hospital;
  } else if (status === 'intact') {
    if (reproduction.birthCount !== '' && reproduction.birthCount !== null && reproduction.birthCount !== undefined) {
      body.birthCount = Number(reproduction.birthCount);
    }
    body.birthCountEstimated = !!reproduction.birthCountEstimated;
  } else if (status === 'pregnant') {
    body.pregnancyDate = reproduction.pregnancyDate;
    body.pregnancyDateEstimated = !!reproduction.pregnancyDateEstimated;
  }
  try {
    await api.setReproduction(id, body);
    await reload();
    initForms();
    showToast('怀孕状态已保存', 'success');
  } catch (e) {
    showToast((e as Error).message, 'error');
  }
}

// ---- 兽药追溯二维码快速录入 ----
type ScanTarget = 'dewInternal' | 'dewExternal' | 'vacTriple' | 'vacRabies';
interface ScanResult {
  drugCode: string;
  name: string;
  batchNo: string;
  manufacturer: string;
}
const scanOpen = ref(false);
const scanTarget = ref<ScanTarget | null>(null);
const scanErr = ref('');
const scanResult = ref<ScanResult | null>(null);
const scanVideo = ref<HTMLVideoElement | null>(null);
let scanStream: MediaStream | null = null;
let scanRaf = 0;

function openScanner(target: ScanTarget) {
  if (!window.confirm('通过扫描兽药产品追溯二维码录入？扫描结果将按分类自动填入本栏药品信息。')) return;
  scanTarget.value = target;
  scanErr.value = '';
  scanResult.value = null;
  scanOpen.value = true;
  nextTick(() => startCamera());
}

function stopCamera() {
  if (scanRaf) {
    cancelAnimationFrame(scanRaf);
    scanRaf = 0;
  }
  if (scanStream) {
    scanStream.getTracks().forEach((t) => t.stop());
    scanStream = null;
  }
  if (scanVideo.value) scanVideo.value.srcObject = null;
}

async function startCamera() {
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    if (scanVideo.value) {
      scanVideo.value.srcObject = scanStream;
      await scanVideo.value.play();
      scanRaf = requestAnimationFrame(scanTick);
    }
  } catch {
    scanErr.value = '无法打开摄像头，请改用「上传图片识别」';
  }
}

function scanTick() {
  const video = scanVideo.value;
  if (video && video.readyState >= 2 && video.videoWidth > 0) {
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(imageData.data, canvas.width, canvas.height);
      if (code && code.data) {
        handleScanText(code.data);
        return;
      }
    }
  }
  scanRaf = requestAnimationFrame(scanTick);
}

function handleScanText(text: string) {
  const segs = text.split(/[，,]/).map((s) => s.trim());
  if (segs.length < 4) {
    scanErr.value = '二维码内容格式不正确，请重试';
    stopCamera();
    return;
  }
  scanResult.value = {
    drugCode: segs[0],
    name: segs[1],
    batchNo: segs[2],
    manufacturer: segs[3],
  };
  stopCamera();
}

async function onScanUpload(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  scanErr.value = '';
  try {
    const dataUrl = await new Promise<string>((res, rej) => {
      const rd = new FileReader();
      rd.onload = () => res(String(rd.result));
      rd.onerror = () => rej(new Error('读取图片失败'));
      rd.readAsDataURL(file);
    });
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error('图片加载失败'));
      im.src = dataUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(imageData.data, canvas.width, canvas.height);
    if (!code || !code.data) {
      scanErr.value = '未能识别二维码，请重试或更换图片';
    } else {
      handleScanText(code.data);
    }
  } catch {
    scanErr.value = '图片识别失败，请重试';
  } finally {
    input.value = '';
  }
}

function confirmScanFill() {
  const r = scanResult.value;
  const target = scanTarget.value;
  if (!r || !target) return;
  const map: Record<ScanTarget, any> = {
    dewInternal: dewInternal.drug,
    dewExternal: dewExternal.drug,
    vacTriple: vacTriple.drug,
    vacRabies: vacRabies.drug
  };
  const drug = map[target];
  drug.name = r.name;
  drug.drugCode = r.drugCode;
  drug.batchNo = r.batchNo;
  drug.manufacturer = r.manufacturer;
  showToast('已按追溯码填入', 'success');
  closeScanner();
}

function closeScanner() {
  stopCamera();
  scanOpen.value = false;
  scanTarget.value = null;
  scanResult.value = null;
  scanErr.value = '';
}

function dewToRecord(f: any): DewormingRecord {
  return {
    kind: f.kind,
    combo: f.kind === 'internal' ? !!f.combo : false,
    date: f.date,
    drug: { ...f.drug },
    validity: { value: Number(f.validity.value), unit: f.validity.unit }
  };
}
async function saveDeworm(kind: 'internal' | 'external') {
  err.value = '';
  const f = kind === 'internal' ? dewInternal : dewExternal;
  const v = validateDewormingValidity({ value: Number(f.validity.value), unit: f.validity.unit }, kind === 'internal' && f.combo ? 'combo' : kind);
  if (!v.valid) {
    showToast(v.reason || '有效期不合法', 'error');
    return;
  }
  try {
    const body = kind === 'internal' ? { internal: dewToRecord(f) } : { external: dewToRecord(f) };
    await api.setDeworming(id, body);
    await reload();
    initForms();
    showToast(kind === 'internal' ? '内驱记录已保存' : '外驱记录已保存', 'success');
  } catch (e) {
    showToast((e as Error).message, 'error');
  }
}

function vacToRecord(f: any): VaccinationRecord {
  return {
    date: f.date,
    drug: { ...f.drug },
    validity: { value: Number(f.validity.value), unit: f.validity.unit }
  };
}
async function saveRabies(replaceLatest = false) {
  err.value = '';
  const v = validateVaccinationValidity({ value: Number(vacRabies.validity.value), unit: vacRabies.validity.unit });
  if (!v.valid) {
    showToast(v.reason || '有效期不合法', 'error');
    return;
  }
  try {
    const body: any = { rabies: [vacToRecord(vacRabies)] };
    if (replaceLatest) body.rabiesReplaceLatest = true;
    await api.setVaccinations(id, body);
    await reload();
    initForms();
    showToast(replaceLatest ? '狂犬疫苗已更新上一条' : '狂犬疫苗记录已保存', 'success');
  } catch (e) {
    showToast((e as Error).message, 'error');
  }
}
async function saveTriple(replaceLatest = false) {
  err.value = '';
  const existing = pet.value?.vaccinations?.triple;
  const version = existing ? existing.version : vacTripleVersion.value;
  if (!version) {
    showToast('请先选择猫三联针次版本（一针/两针/三针）', 'error');
    return;
  }
  const v = validateVaccinationValidity({ value: Number(vacTriple.validity.value), unit: vacTriple.validity.unit });
  if (!v.valid) {
    showToast(v.reason || '有效期不合法', 'error');
    return;
  }
  try {
    const body: any = { triple: { version, records: [vacToRecord(vacTriple)] } };
    if (replaceLatest) body.tripleReplaceLatest = true;
    await api.setVaccinations(id, body);
    await reload();
    initForms();
    showToast(replaceLatest ? '猫三联已更新上一条' : '猫三联记录已保存', 'success');
  } catch (e) {
    showToast((e as Error).message, 'error');
  }
}

/** 表单是否未填写（药品名为空即视为未填写）。 */
function formUnfilled(f: any): boolean {
  return !String(f?.drug?.name ?? '').trim();
}

/**
 * 「修改上一条（覆盖最新）」统一行为：
 * - 表单未填写 → 回填上一条记录（不提交），方便快速修改；
 * - 表单已有内容 → 直接覆盖提交上一条。
 */
async function editLatest(target: 'internal' | 'external' | 'rabies' | 'triple'): Promise<void> {
  if (target === 'internal' || target === 'external') {
    const f = target === 'internal' ? dewInternal : dewExternal;
    const latest = target === 'internal' ? latestDewInternal.value : latestDewExternal.value;
    if (formUnfilled(f)) {
      if (!latest) {
        showToast('还没有上一条记录可填入', 'error');
        return;
      }
      fillDewForm(f, latest);
      showToast('已填入上一条记录，修改后点击保存', 'success');
      return;
    }
    await saveDeworm(target);
    return;
  }
  if (target === 'rabies') {
    if (formUnfilled(vacRabies)) {
      const latest = latestRabiesRec.value;
      if (!latest) {
        showToast('还没有上一条记录可填入', 'error');
        return;
      }
      fillVacForm(vacRabies, latest);
      showToast('已填入上一条记录，修改后点击保存', 'success');
      return;
    }
    await saveRabies(true);
    return;
  }
  if (formUnfilled(vacTriple)) {
    const latest = latestTripleRec.value;
    if (!latest) {
      showToast('还没有上一条记录可填入', 'error');
      return;
    }
    fillVacForm(vacTriple, latest);
    showToast('已填入上一条记录，修改后点击保存', 'success');
    return;
  }
  await saveTriple(true);
}

async function onWechatQr(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  wechatDecodeErr.value = '';
  const dataUrl = await new Promise<string>((res) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('图片加载失败'));
    im.src = dataUrl;
  });
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = jsQR(imageData.data, canvas.width, canvas.height);
  if (!code || !code.data) {
    wechatDecodeErr.value = '二维码解码失败，请重试或重传一张更清晰的微信二维码';
    contact.wechatPayload = '';
    input.value = '';
    return;
  }
  contact.wechatPayload = code.data;
  input.value = '';
}

async function saveContact() {
  err.value = '';
  try {
    await api.setContact(id, {
      phone: contact.phone.trim() || undefined,
      qq: contact.qq.trim() || undefined,
      wechatPayload: contact.wechatPayload.trim() || undefined,
      daily: contact.daily,
      lost: contact.lost
    });
    await reload();
    initForms();
    showToast('联系方式已保存', 'success');
  } catch (e) {
    showToast((e as Error).message, 'error');
  }
}
</script>

<template>
  <div class="page" v-if="pet">
    <div class="row head">
      <button class="small ghost" @click="router.push(adminBase())">返回列表</button>
      <h2>{{ pet.name }} <span class="muted">#{{ pet.id }}</span></h2>
    </div>
    <p class="muted">物种：{{ pet.species === 'cat' ? '猫' : '狗' }}（创建后不可改） · id 永久不可改</p>
    <p v-if="err" style="color: var(--red)">{{ err }}</p>

    <!-- 照片 -->
    <div class="card">
      <h3 class="sec">宠物照片（必填 · 3:4 · jpg/png · ≤5MB）</h3>
      <div v-if="pet.photo || photoPreview" class="photo-box">
        <img :src="photoPreview || api.photoUrl(pet.id)" style="width: 120px; height: 160px; object-fit: cover; border-radius: 8px" />
      </div>
      <p v-else class="muted">尚未上传照片（档案为草稿，访客不可见）</p>
      <label class="upload mt">
        选择照片（可缩放、拖动，自行裁剪为 3:4）
        <input type="file" accept="image/jpeg,image/png" @change="onPhoto" />
      </label>
    </div>

    <!-- 照片裁剪弹窗 -->
    <PhotoCropper
      v-if="showCropper && cropFile"
      :file="cropFile"
      @confirm="onCropConfirm"
      @cancel="onCropCancel"
    />

    <!-- 出生日期 -->
    <div class="card">
      <h3 class="sec">出生日期（精确到月）</h3>
      <div class="row wrap mt">
        <input v-model.number="birth.year" type="number" placeholder="年" style="width: 100px" />
        <select v-model.number="birth.month" style="width: 100px">
          <option v-for="m in 12" :key="m" :value="m">{{ m }} 月</option>
        </select>
        <label class="row" style="gap: 4px"><input type="checkbox" v-model="birth.estimated" style="width: auto" /> 推测</label>
      </div>
      <button class="mt" @click="saveBirth">保存出生日期</button>
    </div>

    <!-- 绝育 / 怀孕 -->
    <div class="card">
      <h3 class="sec">{{ isFemalePet ? '怀孕状态' : '绝育' }}</h3>
      <template v-if="isFemalePet">
        <div class="row mt wrap" style="gap: 16px">
          <label class="row" style="gap: 4px"><input type="radio" value="sterilized" v-model="reproduction.status" style="width: auto" /> 已绝育</label>
          <label class="row" style="gap: 4px"><input type="radio" value="intact" v-model="reproduction.status" style="width: auto" /> 未绝育</label>
          <label class="row" style="gap: 4px"><input type="radio" value="pregnant" v-model="reproduction.status" style="width: auto" /> 怀孕</label>
          <label class="row" style="gap: 4px"><input type="radio" value="unknown" v-model="reproduction.status" style="width: auto" /> 不明</label>
        </div>
        <template v-if="reproduction.status === 'sterilized'">
          <div class="row wrap mt">
            <input v-model.number="reproduction.year" type="number" placeholder="年" style="width: 100px" />
            <select v-model.number="reproduction.month" style="width: 100px">
              <option v-for="m in 12" :key="m" :value="m">{{ m }} 月</option>
            </select>
          </div>
          <input v-model="reproduction.hospital" class="mt" placeholder="绝育医院" />
        </template>
        <template v-else-if="reproduction.status === 'intact'">
          <div class="row mt" style="gap: 10px; align-items: center">
            <input v-model.number="reproduction.birthCount" type="number" min="0" placeholder="生育次数" style="width: 120px" />
            <label class="row" style="gap: 4px"><input type="checkbox" v-model="reproduction.birthCountEstimated" style="width: auto" /> 推测</label>
          </div>
        </template>
        <template v-else-if="reproduction.status === 'pregnant'">
          <div class="field mt"><label>怀孕日期（精确到日）</label><input v-model="reproduction.pregnancyDate" type="date" /></div>
          <label class="row" style="gap: 4px"><input type="checkbox" v-model="reproduction.pregnancyDateEstimated" style="width: auto" /> 推测</label>
          <p v-if="gestationPreview" class="muted mt">孕周：{{ gestationPreview }}</p>
        </template>
        <button class="mt" @click="saveReproduction">保存怀孕状态</button>
      </template>
      <template v-else>
        <div class="row mt" style="gap: 16px">
          <label class="row" style="gap: 4px"><input type="radio" :value="false" v-model="neuter.neutered" style="width: auto" /> 未绝育</label>
          <label class="row" style="gap: 4px"><input type="radio" :value="true" v-model="neuter.neutered" style="width: auto" /> 已绝育</label>
        </div>
        <template v-if="neuter.neutered">
          <div class="row wrap mt">
            <input v-model.number="neuter.year" type="number" placeholder="年" style="width: 100px" />
            <select v-model.number="neuter.month" style="width: 100px">
              <option v-for="m in 12" :key="m" :value="m">{{ m }} 月</option>
            </select>
          </div>
          <input v-model="neuter.hospital" class="mt" placeholder="绝育医院" />
        </template>
        <button class="mt" @click="saveNeuter">保存绝育信息</button>
      </template>
    </div>

    <!-- 驱虫（内） -->
    <div class="card">
      <div class="row" style="justify-content: space-between; align-items: center">
        <h3 class="sec">内驱</h3>
        <button class="small ghost" @click="openScanner('dewInternal')">📷 扫码录入</button>
      </div>
      <label class="row mt" style="gap: 6px"><input type="checkbox" v-model="dewInternal.combo" style="width: auto" /> 内外同驱（本条同时视为一次外驱）</label>
      <div class="field mt"><label>驱虫时间（精确到日）</label><input v-model="dewInternal.date" type="date" /></div>
      <div class="grid2 mt">
        <input v-model="dewInternal.drug.name" placeholder="药品名" />
        <input v-model="dewInternal.drug.tradeName" placeholder="商品名（可选）" />
        <input v-model="dewInternal.drug.manufacturer" placeholder="生产企业" />
        <input v-model="dewInternal.drug.drugCode" placeholder="兽药追溯码" />
        <input v-model="dewInternal.drug.batchNo" placeholder="兽药批号" />
      </div>
      <div class="row mt" style="gap: 8px">
        <input v-model.number="dewInternal.validity.value" type="number" placeholder="有效期" style="width: 90px" />
        <select v-model="dewInternal.validity.unit" style="width: 90px">
          <option value="day">日</option>
          <option value="month">月</option>
          <option value="year">年</option>
        </select>
        <span class="muted">{{ dewInternal.combo ? '内外同驱上限 3 个月' : '内驱上限 6 个月' }}</span>
      </div>
      <p class="muted mt">
        <template v-if="hasInternalDew">当前内驱记录：{{ latestDewInternal?.date }} · {{ latestDewInternal?.drug.name }}（保存将覆盖此条）</template>
        <template v-else>尚无内驱记录，保存后新增一条</template>
      </p>
      <div class="row mt" style="gap: 8px">
        <button @click="saveDeworm('internal')">保存内驱记录</button>
        <button v-if="hasInternalDew" class="ghost" @click="editLatest('internal')">修改上一条（覆盖最新）</button>
      </div>
    </div>

    <!-- 驱虫（外） -->
    <div class="card">
      <div class="row" style="justify-content: space-between; align-items: center">
        <h3 class="sec">外驱</h3>
        <button class="small ghost" @click="openScanner('dewExternal')">📷 扫码录入</button>
      </div>
      <div class="field mt"><label>驱虫时间（精确到日）</label><input v-model="dewExternal.date" type="date" /></div>
      <div class="grid2 mt">
        <input v-model="dewExternal.drug.name" placeholder="药品名" />
        <input v-model="dewExternal.drug.tradeName" placeholder="商品名（可选）" />
        <input v-model="dewExternal.drug.manufacturer" placeholder="生产企业" />
        <input v-model="dewExternal.drug.drugCode" placeholder="兽药追溯码" />
        <input v-model="dewExternal.drug.batchNo" placeholder="兽药批号" />
      </div>
      <div class="row mt" style="gap: 8px">
        <input v-model.number="dewExternal.validity.value" type="number" placeholder="有效期" style="width: 90px" />
        <select v-model="dewExternal.validity.unit" style="width: 90px">
          <option value="day">日</option>
          <option value="month">月</option>
          <option value="year">年</option>
        </select>
        <span class="muted">外驱上限 3 个月</span>
      </div>
      <p class="muted mt">
        <template v-if="hasExternalDew">当前外驱记录：{{ latestDewExternal?.date }} · {{ latestDewExternal?.drug.name }}（保存将覆盖此条）</template>
        <template v-else>尚无外驱记录，保存后新增一条</template>
      </p>
      <p v-if="!hasExternalDew && latestComboInternal" class="muted">
        当前外驱信息来自内驱的「内外同驱」记录（{{ latestComboInternal.date }} · {{ latestComboInternal.drug.name }}），请到「内驱」处修改并勾选内外同驱
      </p>
      <div class="row mt" style="gap: 8px">
        <button @click="saveDeworm('external')">保存外驱记录</button>
        <button v-if="hasExternalDew" class="ghost" @click="editLatest('external')">修改上一条（覆盖最新）</button>
      </div>
    </div>

    <!-- 疫苗：猫三联（仅猫） -->
    <div class="card" v-if="pet.species === 'cat'">
      <div class="row" style="justify-content: space-between; align-items: center">
        <h3 class="sec">猫三联疫苗</h3>
        <button class="small ghost" @click="openScanner('vacTriple')">📷 扫码录入</button>
      </div>
      <p class="muted">当前进度：{{ pet.vaccinations?.triple ? '已完成 ' + pet.vaccinations.triple.cumulativeDoses + ' 针' : '未开始' }}
        <span v-if="vacTripleVersion">（{{ vacTripleVersion }} 针版本）</span>
      </p>
      <div v-if="!pet.vaccinations?.triple" class="field mt">
        <label>针次版本（选定后不可改）</label>
        <select v-model.number="vacTripleVersion">
          <option :value="null" disabled>请选择</option>
          <option :value="1">一针</option>
          <option :value="2">两针</option>
          <option :value="3">三针</option>
        </select>
      </div>
      <div class="field mt"><label>接种日期（精确到日）</label><input v-model="vacTriple.date" type="date" /></div>
      <div class="grid2 mt">
        <input v-model="vacTriple.drug.name" placeholder="药品名" />
        <input v-model="vacTriple.drug.tradeName" placeholder="商品名（可选）" />
        <input v-model="vacTriple.drug.manufacturer" placeholder="生产企业" />
        <input v-model="vacTriple.drug.drugCode" placeholder="兽药追溯码" />
        <input v-model="vacTriple.drug.batchNo" placeholder="兽药批号" />
      </div>
      <div class="row mt" style="gap: 8px">
        <input v-model.number="vacTriple.validity.value" type="number" placeholder="有效期" style="width: 90px" />
        <select v-model="vacTriple.validity.unit" style="width: 90px">
          <option value="day">日</option>
          <option value="month">月</option>
          <option value="year">年</option>
        </select>
        <span class="muted">范围一周~三年，默认一年</span>
      </div>
      <p v-if="hasTripleRecords" class="muted mt">将覆盖：{{ latestTripleRec?.date }} · {{ latestTripleRec?.drug.name }}</p>
      <div class="row mt" style="gap: 8px">
        <button @click="saveTriple(false)">保存（新增一条）</button>
        <button v-if="hasTripleRecords" class="ghost" @click="editLatest('triple')">修改上一条（覆盖最新）</button>
      </div>
    </div>

    <!-- 狂犬 -->
    <div class="card">
      <div class="row" style="justify-content: space-between; align-items: center">
        <h3 class="sec">狂犬疫苗</h3>
        <button class="small ghost" @click="openScanner('vacRabies')">📷 扫码录入</button>
      </div>
      <div class="field mt"><label>接种日期（精确到日）</label><input v-model="vacRabies.date" type="date" /></div>
      <div class="grid2 mt">
        <input v-model="vacRabies.drug.name" placeholder="药品名" />
        <input v-model="vacRabies.drug.tradeName" placeholder="商品名（可选）" />
        <input v-model="vacRabies.drug.manufacturer" placeholder="生产企业" />
        <input v-model="vacRabies.drug.drugCode" placeholder="兽药追溯码" />
        <input v-model="vacRabies.drug.batchNo" placeholder="兽药批号" />
      </div>
      <div class="row mt" style="gap: 8px">
        <input v-model.number="vacRabies.validity.value" type="number" placeholder="有效期" style="width: 90px" />
        <select v-model="vacRabies.validity.unit" style="width: 90px">
          <option value="day">日</option>
          <option value="month">月</option>
          <option value="year">年</option>
        </select>
        <span class="muted">范围一周~三年，默认一年</span>
      </div>
      <p v-if="hasRabiesRecords" class="muted mt">将覆盖：{{ latestRabiesRec?.date }} · {{ latestRabiesRec?.drug.name }}</p>
      <div class="row mt" style="gap: 8px">
        <button @click="saveRabies(false)">保存（新增一条）</button>
        <button v-if="hasRabiesRecords" class="ghost" @click="editLatest('rabies')">修改上一条（覆盖最新）</button>
      </div>
    </div>

    <!-- 联系方式 -->
    <div class="card">
      <h3 class="sec">主人联系方式（可选）</h3>
      <div class="field mt"><label>手机号</label><input v-model="contact.phone" placeholder="11 位手机号" /></div>
      <div class="field mt"><label>QQ 号</label><input v-model="contact.qq" placeholder="5~12 位数字" /></div>
      <div class="field mt">
        <label>微信二维码（上传后自动解码，只保存信息不存图）</label>
        <input type="file" accept="image/*" @change="onWechatQr" />
        <p v-if="wechatDecodeErr" style="color: var(--red)">{{ wechatDecodeErr }}</p>
        <p v-if="contact.wechatPayload" class="muted">已解码：{{ contact.wechatPayload }}</p>
      </div>
      <h4 class="mt">公开设置（默认全不公开）</h4>
      <div class="pub-grid">
        <div></div><div class="muted center">手机号</div><div class="muted center">QQ</div><div class="muted center">微信</div>
        <div class="muted">日常</div>
        <label class="center"><input type="checkbox" v-model="contact.daily.phone" /></label>
        <label class="center"><input type="checkbox" v-model="contact.daily.qq" /></label>
        <label class="center"><input type="checkbox" v-model="contact.daily.wechat" /></label>
        <div class="muted">走失时</div>
        <label class="center"><input type="checkbox" v-model="contact.lost.phone" /></label>
        <label class="center"><input type="checkbox" v-model="contact.lost.qq" /></label>
        <label class="center"><input type="checkbox" v-model="contact.lost.wechat" /></label>
      </div>
      <button class="mt" @click="saveContact">保存联系方式</button>
    </div>

    <!-- 扫码录入弹窗 -->
    <div v-if="scanOpen && !scanResult" class="overlay" @click.self="closeScanner">
      <div class="modal col">
        <h3>扫码录入</h3>
        <video ref="scanVideo" autoplay playsinline muted style="width: 100%; max-height: 320px; background: #000; border-radius: 8px"></video>
        <p v-if="scanErr" style="color: var(--red)">{{ scanErr }}</p>
        <p class="muted">将兽药追溯二维码置于取景框内，识别后自动解析。</p>
        <label class="mt upload">
          上传图片识别（无摄像头时可用）
          <input type="file" accept="image/*" @change="onScanUpload" />
        </label>
        <div class="row mt">
          <div class="spacer"></div>
          <button class="ghost" @click="closeScanner">取消</button>
        </div>
      </div>
    </div>

    <!-- 扫描结果确认 -->
    <div v-if="scanResult" class="overlay" @click.self="closeScanner">
      <div class="modal col">
        <h3>扫描结果</h3>
        <p class="mt">兽药追溯码：{{ scanResult.drugCode }}</p>
        <p>药品名：{{ scanResult.name }}</p>
        <p>兽药批号：{{ scanResult.batchNo }}</p>
        <p>生产企业：{{ scanResult.manufacturer }}</p>
        <div class="row mt">
          <button class="ghost" @click="closeScanner">取消</button>
          <div class="spacer"></div>
          <button @click="confirmScanFill">确认填入</button>
        </div>
      </div>
    </div>
  </div>
  <div v-else class="page center" style="padding: 60px 20px">
    <p class="muted">{{ err || '加载中…' }}</p>
  </div>
</template>

<style scoped>
.page {
  padding: 16px;
}
.head {
  margin-bottom: 8px;
  gap: 10px;
}
.sec {
  font-size: 16px;
}
.grid2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.upload {
  display: block;
}
.upload input {
  margin-top: 6px;
}
.pub-grid {
  display: grid;
  grid-template-columns: 70px 1fr 1fr 1fr;
  gap: 8px;
  align-items: center;
  margin-top: 8px;
}
.pub-grid label input {
  width: auto;
}
</style>
