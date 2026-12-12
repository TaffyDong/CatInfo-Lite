<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { getLatestInternalRecord, getLatestExternalRecord, computeTripleProgress, computeGestation, isInEffect } from '@catinfo/shared';
import type { DewormingRecord, VaccinationRecord, CatTripleInfo, ReproductiveInfo } from '@catinfo/shared';
import { api } from '../lib/api';
import { ageText } from '../lib/util';
import { site } from '../lib/site';
import QRCode from 'qrcode';

const route = useRoute();
const router = useRouter();
const pet = ref<any>(null);
const notFound = ref(false);
const loadError = ref('');
const showLost = ref(false);
const activeDewormTab = ref<'internal' | 'external'>('internal');
const activeVaccineTab = ref<'triple' | 'rabies'>('rabies');
const wechatQr = ref<Record<string, string>>({});
const nowIso = new Date().toISOString().slice(0, 10);

// ──「照片占屏」时的底部半透明信息浮条 + 下拉查看完整照片 ──
const nameRow = ref<HTMLElement | null>(null);
const photoWrap = ref<HTMLElement | null>(null);
const floatVisible = ref(false);
const baseOpacity = ref(0.55);
const pullOffset = ref(0);
const showFullImage = ref(false);
const PULL_HINT_THRESHOLD = 80; // 下拉到此距离（px）：顶部出现「下拉查看完整照片」提示
const PULL_THRESHOLD = 150; // 下拉到此距离（px）才真正弹出「完整照片」（调高，降低误触）

// 浮条最终不透明度：基础值（随滚动上升）× 下拉渐隐系数
const floatOpacity = computed(() => {
  const fade = 1 - Math.min(pullOffset.value / PULL_THRESHOLD, 1);
  return Math.max(0, baseOpacity.value * fade);
});
const showFloatBar = computed(
  () => floatVisible.value && !showFullImage.value && !notFound.value && !loadError.value
);
// 顶部下拉提示条：超过提示阈值后出现，随继续下拉渐显
const hintOpacity = computed(() =>
  Math.min(1, Math.max(0, (pullOffset.value - PULL_HINT_THRESHOLD) / 30))
);
const showPullHint = computed(
  () => pullOffset.value >= PULL_HINT_THRESHOLD && !showFullImage.value && !notFound.value && !loadError.value
);

// 依据滚动位置更新浮条：信息行进入视口后隐藏（交回正常列表），否则按滚动进度调不透明度
function updateFloatState() {
  if (!pet.value) {
    floatVisible.value = false;
    return;
  }
  const vh = window.innerHeight || document.documentElement.clientHeight;
  const y = window.scrollY || 0;
  const nr = nameRow.value;
  if (nr) {
    const top = nr.getBoundingClientRect().top;
    floatVisible.value = top > vh * 0.9;
  } else {
    floatVisible.value = false;
  }
  const p = photoWrap.value;
  const photoH = p ? p.offsetHeight : vh;
  const frac = Math.min(1, Math.max(0, y / Math.max(1, photoH * 0.85)));
  baseOpacity.value = 0.55 + frac * 0.45;
}

// 下拉手势（顶部 overscroll / 桌面上滚）→ 浮条渐隐；先出现顶部提示，达到阈值才弹出完整照片
let touchStartY = 0;
let touchPulling = false;

function onTouchStart(e: TouchEvent) {
  touchPulling = (window.scrollY || 0) <= 0 && e.touches.length === 1;
  if (touchPulling) touchStartY = e.touches[0].clientY;
}
function onTouchMove(e: TouchEvent) {
  if (!touchPulling) return;
  const y = window.scrollY || 0;
  const dy = e.touches[0].clientY - touchStartY;
  if (y <= 0 && dy > 0) {
    pullOffset.value = dy;
    if (dy >= PULL_THRESHOLD) {
      openFullImage();
      touchPulling = false;
      pullOffset.value = 0;
    }
  } else {
    pullOffset.value = 0;
    if (dy < -6) touchPulling = false;
  }
}
function onTouchEnd() {
  touchPulling = false;
  pullOffset.value = 0;
}

let wheelAccum = 0;
function onWheel(e: WheelEvent) {
  const y = window.scrollY || 0;
  if (y <= 0 && e.deltaY < 0) {
    wheelAccum += -e.deltaY;
    pullOffset.value = wheelAccum;
    if (wheelAccum >= PULL_THRESHOLD) {
      openFullImage();
      wheelAccum = 0;
      pullOffset.value = 0;
    }
  } else if (wheelAccum !== 0) {
    wheelAccum = 0;
    pullOffset.value = 0;
  }
}

let fullImageOpenedAt = 0;
function openFullImage() {
  showFullImage.value = true;
  fullImageOpenedAt = Date.now();
}
function closeFullImage() {
  // 防止手势抬起瞬间的合成点击立刻把刚弹出的图片关掉
  if (Date.now() - fullImageOpenedAt < 350) return;
  showFullImage.value = false;
}

onBeforeUnmount(() => {
  window.removeEventListener('scroll', updateFloatState);
  window.removeEventListener('resize', updateFloatState);
  window.removeEventListener('touchstart', onTouchStart);
  window.removeEventListener('touchmove', onTouchMove);
  window.removeEventListener('touchend', onTouchEnd);
  window.removeEventListener('wheel', onWheel);
  document.body.style.overflow = '';
});

watch(showFullImage, (v) => {
  document.body.style.overflow = v ? 'hidden' : '';
});

function padId(raw: string): string {
  return /^\d{1,3}$/.test(raw) ? raw.padStart(3, '0') : raw;
}

onMounted(async () => {
  const id = padId(String(route.params.id));
  try {
    pet.value = await api.publicPet(id);
    if (pet.value?.name) document.title = `${pet.value.name}-${site.siteName}`;
    if (pet.value?.species === 'cat') activeVaccineTab.value = 'rabies';
    if (pet.value?.lost?.isLost) showLost.value = true;
    await nextTick();
    buildWechatQr();
  } catch (e: unknown) {
    const status = (e as { status?: number }).status;
    if (status === 404) notFound.value = true;
    else loadError.value = (e as Error).message || '加载失败';
  }
  updateFloatState();
  window.addEventListener('scroll', updateFloatState, { passive: true });
  window.addEventListener('resize', updateFloatState);
  window.addEventListener('touchstart', onTouchStart, { passive: true });
  window.addEventListener('touchmove', onTouchMove, { passive: true });
  window.addEventListener('touchend', onTouchEnd, { passive: true });
  window.addEventListener('wheel', onWheel, { passive: true });
});

async function buildWechatQr() {
  const list = pet.value?.contacts ?? [];
  for (const c of list) {
    if (c.channel === 'wechat' && !wechatQr.value[c.value]) {
      try {
        wechatQr.value[c.value] = await QRCode.toDataURL(c.value, { margin: 1, width: 220 });
      } catch {
        /* 生成失败则忽略 */
      }
    }
  }
}

const internal = computed<DewormingRecord | undefined>(() => getLatestInternalRecord(pet.value?.deworming ?? []));
const external = computed<DewormingRecord | undefined>(() => getLatestExternalRecord(pet.value?.deworming ?? []));
const dewStatus = computed(() => pet.value?.derived?.dewormingStatus ?? { color: 'white', text: '', internalInEffect: false, externalInEffect: false });
const vacStatus = computed(() => pet.value?.derived?.vaccinationStatus ?? { color: 'white', text: '' });
const nameColor = computed(() => pet.value?.derived?.nameColor ?? 'default');
const isCat = computed(() => pet.value?.species === 'cat');
const isFemale = computed(() => pet.value?.sex === 'female');
const repro = computed<ReproductiveInfo | undefined>(() => pet.value?.reproduction);
const gestationText = computed(() => {
  const r = repro.value;
  if (r?.status === 'pregnant' && r.pregnancyDate) {
    try {
      return computeGestation(r.pregnancyDate, nowIso).text;
    } catch {
      return '';
    }
  }
  return '';
});
const triple = computed<CatTripleInfo | undefined>(() => pet.value?.vaccinations?.triple);
const tripleProgress = computed(() => (triple.value ? computeTripleProgress(triple.value) : null));

function latestByDate(records: VaccinationRecord[]): VaccinationRecord | undefined {
  let best: VaccinationRecord | undefined;
  for (const r of records) if (best === undefined || r.date > best.date) best = r;
  return best;
}
const latestRabies = computed<VaccinationRecord | undefined>(() =>
  latestByDate(pet.value?.vaccinations?.rabies ?? [])
);
const latestTriple = computed<VaccinationRecord | undefined>(() =>
  latestByDate(triple.value?.records ?? [])
);
const latestRabiesInEffect = computed(() =>
  latestRabies.value ? isInEffect(latestRabies.value.date, latestRabies.value.validity, nowIso) : false
);
const latestTripleInEffect = computed(() =>
  latestTriple.value ? isInEffect(latestTriple.value.date, latestTriple.value.validity, nowIso) : false
);

function validityText(v: { value: number; unit: string } | undefined): string {
  if (!v) return '';
  const u = v.unit === 'day' ? '天' : v.unit === 'month' ? '个月' : '年';
  return `${v.value}${u}`;
}
function inEffectLabel(inEffect: boolean): { text: string; cls: string } {
  return inEffect ? { text: '有效', cls: 'ok' } : { text: '已过期', cls: 'exp' };
}
function copyQQ(v: string) {
  navigator.clipboard?.writeText(v).catch(() => {
    /* 降级：选中文本 */
  });
}
</script>

<template>
  <div class="page">
    <div v-if="notFound" class="center" style="padding: 70px 20px">
      <div style="font-size: 46px">🐾</div>
      <h2>未找到该宠物</h2>
      <p class="muted">id 可能有误，请返回首页重新输入。</p>
      <router-link to="/"><button class="ghost mt">返回首页</button></router-link>
    </div>

    <div v-else-if="loadError" class="center" style="padding: 70px 20px">
      <p class="muted">{{ loadError }}</p>
      <router-link to="/"><button class="ghost mt">返回首页</button></router-link>
    </div>

    <div v-else-if="pet">
      <!-- 1. 照片 -->
      <div ref="photoWrap" class="photo-wrap">
        <img :src="api.photoUrl(pet.id)" alt="宠物照片" class="photo" />
      </div>

      <!-- 2. 姓名 + 年龄 -->
      <div ref="nameRow" class="name-row">
        <h1 class="name" :class="nameColor">{{ pet.name }}</h1>
        <span v-if="pet.sex" class="sex" :class="pet.sex">{{ pet.sex === 'male' ? '♂' : '♀' }}</span>
        <span class="age">
          {{ ageText(pet.birth) }}
          <span v-if="pet.birth?.estimated" class="muted">（推测）</span>
        </span>
      </div>

      <!-- 3. 绝育 / 怀孕 -->
      <div class="card">
        <h3 class="sec-title">{{ isFemale ? '绝育 / 怀孕情况' : '绝育情况' }}</h3>
        <template v-if="isFemale">
          <template v-if="repro?.status === 'sterilized'">
            <p>已绝育</p>
            <p class="muted">时间：{{ repro.neuterDate ? repro.neuterDate.year + ' 年 ' + repro.neuterDate.month + ' 月' : '' }}</p>
            <p class="muted">医院：{{ repro.neuterHospital || '—' }}</p>
          </template>
          <template v-else-if="repro?.status === 'intact'">
            <p>未绝育</p>
            <p v-if="repro.birthCount !== undefined" class="muted">生育次数：{{ repro.birthCount }} 次<span v-if="repro.birthCountEstimated">（推测）</span></p>
          </template>
          <template v-else-if="repro?.status === 'pregnant'">
            <p>怀孕</p>
            <p class="muted">怀孕日期：{{ repro.pregnancyDate }}<span v-if="repro.pregnancyDateEstimated">（推测）</span></p>
            <p class="muted">孕周：{{ gestationText }}</p>
          </template>
          <template v-else>
            <p>怀孕情况不明</p>
          </template>
        </template>
        <template v-else>
          <template v-if="pet.neutered?.neutered">
            <p>已绝育</p>
            <p class="muted">时间：{{ pet.neutered.date ? pet.neutered.date.year + ' 年 ' + pet.neutered.date.month + ' 月' : '' }}</p>
            <p class="muted">医院：{{ pet.neutered.hospital || '—' }}</p>
          </template>
          <template v-else>
            <p>未绝育</p>
          </template>
        </template>
      </div>

      <!-- 4. 疫苗 -->
      <div class="card">
        <div class="row" style="justify-content: space-between">
          <h3 class="sec-title">疫苗情况</h3>
          <button class="small ghost" @click="router.push('/' + pet.id + '/vaccinations')">查看更多</button>
        </div>
        <div class="mt" style="margin-bottom: 10px">
          <span class="chip" :class="vacStatus.color">{{ vacStatus.text }}</span>
        </div>
        <div class="tabs">
          <div class="tab" :class="{ active: activeVaccineTab === 'rabies' }" @click="activeVaccineTab = 'rabies'">狂犬疫苗</div>
          <div v-if="isCat" class="tab" :class="{ active: activeVaccineTab === 'triple' }" @click="activeVaccineTab = 'triple'">猫三联</div>
        </div>
        <div v-if="isCat && activeVaccineTab === 'triple'">
          <template v-if="latestTriple">
            <div class="rec-head">
              <strong>{{ latestTriple.drug.name }}</strong>
              <span class="tag" :class="inEffectLabel(latestTripleInEffect).cls">
                {{ inEffectLabel(latestTripleInEffect).text }}
              </span>
            </div>
            <p class="muted">针次版本：{{ triple?.version }} 针 · {{ tripleProgress?.text }}</p>
            <p class="muted">接种时间：{{ latestTriple.date }}</p>
            <p class="muted" v-if="latestTriple.drug.tradeName">商品名：{{ latestTriple.drug.tradeName }}</p>
            <p class="muted">生产企业：{{ latestTriple.drug.manufacturer }}</p>
            <p class="muted">兽药追溯码：{{ latestTriple.drug.drugCode }}</p>
            <p class="muted">兽药批号：{{ latestTriple.drug.batchNo }}</p>
            <p class="muted">有效期：{{ validityText(latestTriple.validity) }}</p>
          </template>
          <p v-else class="muted">暂无猫三联记录</p>
        </div>
        <div v-else>
          <template v-if="latestRabies">
            <div class="rec-head">
              <strong>{{ latestRabies.drug.name }}</strong>
              <span class="tag" :class="inEffectLabel(latestRabiesInEffect).cls">
                {{ inEffectLabel(latestRabiesInEffect).text }}
              </span>
            </div>
            <p class="muted">接种时间：{{ latestRabies.date }}</p>
            <p class="muted" v-if="latestRabies.drug.tradeName">商品名：{{ latestRabies.drug.tradeName }}</p>
            <p class="muted">生产企业：{{ latestRabies.drug.manufacturer }}</p>
            <p class="muted">兽药追溯码：{{ latestRabies.drug.drugCode }}</p>
            <p class="muted">兽药批号：{{ latestRabies.drug.batchNo }}</p>
            <p class="muted">有效期：{{ validityText(latestRabies.validity) }}</p>
          </template>
          <p v-else class="muted">暂无狂犬疫苗记录</p>
        </div>
      </div>

      <!-- 5. 驱虫 -->
      <div class="card">
        <h3 class="sec-title">驱虫情况</h3>
        <div class="mt" style="margin-bottom: 10px">
          <span class="chip" :class="dewStatus.color">{{ dewStatus.text }}</span>
        </div>
        <div class="tabs">
          <div class="tab" :class="{ active: activeDewormTab === 'internal' }" @click="activeDewormTab = 'internal'">内驱</div>
          <div class="tab" :class="{ active: activeDewormTab === 'external' }" @click="activeDewormTab = 'external'">外驱</div>
        </div>
        <div v-if="activeDewormTab === 'internal'">
          <template v-if="internal">
            <div class="rec-head">
              <strong>{{ internal.drug.name }}</strong>
              <span class="tag" :class="inEffectLabel(dewStatus.internalInEffect).cls">
                {{ inEffectLabel(dewStatus.internalInEffect).text }}
              </span>
            </div>
            <p class="muted" v-if="internal.combo">🔗 本条为「内外同驱」，同时视为一次外驱</p>
            <p class="muted">驱虫时间：{{ internal.date }}</p>
            <p class="muted" v-if="internal.drug.tradeName">商品名：{{ internal.drug.tradeName }}</p>
            <p class="muted">生产企业：{{ internal.drug.manufacturer }}</p>
            <p class="muted">兽药追溯码：{{ internal.drug.drugCode }}</p>
            <p class="muted">兽药批号：{{ internal.drug.batchNo }}</p>
            <p class="muted">有效期：{{ validityText(internal.validity) }}</p>
          </template>
          <p v-else class="muted">无内驱记录</p>
        </div>
        <div v-else>
          <template v-if="external">
            <div class="rec-head">
              <strong>{{ external.drug.name }}</strong>
              <span class="tag" :class="inEffectLabel(dewStatus.externalInEffect).cls">
                {{ inEffectLabel(dewStatus.externalInEffect).text }}
              </span>
            </div>
            <p class="muted" v-if="external.kind === 'internal' && external.combo">🔗 本条来自内驱的「内外同驱」记录</p>
            <p class="muted">驱虫时间：{{ external.date }}</p>
            <p class="muted" v-if="external.drug.tradeName">商品名：{{ external.drug.tradeName }}</p>
            <p class="muted">生产企业：{{ external.drug.manufacturer }}</p>
            <p class="muted">兽药追溯码：{{ external.drug.drugCode }}</p>
            <p class="muted">兽药批号：{{ external.drug.batchNo }}</p>
            <p class="muted">有效期：{{ validityText(external.validity) }}</p>
          </template>
          <p v-else class="muted">无外驱记录</p>
        </div>
      </div>

      <!-- 6. 联系主人 -->
      <div v-if="(pet.contacts || []).length" class="card">
        <h3 class="sec-title">联系主人</h3>
        <div class="col mt">
          <template v-for="c in pet.contacts" :key="c.channel">
            <div v-if="c.channel === 'phone'" class="contact-line">
              <span>📱 手机号</span>
              <a :href="'tel:' + c.value">{{ c.value }}</a>
            </div>
            <div v-else-if="c.channel === 'qq'" class="contact-line">
              <span>💬 QQ</span>
              <span class="row" style="gap: 8px">
                <span>{{ c.value }}</span>
                <button class="small ghost" @click="copyQQ(c.value)">复制</button>
              </span>
            </div>
            <div v-else-if="c.channel === 'wechat'" class="contact-line" style="align-items: flex-start; flex-direction: column">
              <span>🟩 微信二维码（长按 / 扫码识别）</span>
              <img v-if="wechatQr[c.value]" :src="wechatQr[c.value]" alt="微信二维码" style="width: 160px; height: 160px; margin-top: 8px" />
            </div>
          </template>
        </div>
      </div>

      <!-- 走失弹窗 -->
      <div v-if="showLost" class="overlay" @click.self="showLost = false">
        <div class="modal">
          <h3 style="color: var(--red)">⚠️ 小猫走失</h3>
          <p class="mt">走失时间：{{ pet.lost?.lostAt || '—' }}</p>
          <p>走失地点：{{ pet.lost?.lostLocation || '—' }}</p>
          <div v-if="(pet.contacts || []).length" class="mt">
            <p class="muted">联系方式（走失时公开）：</p>
            <p v-for="c in pet.contacts" :key="'l' + c.channel">
              {{ c.channel === 'phone' ? '手机号' : c.channel === 'qq' ? 'QQ' : '微信二维码' }}：{{ c.channel === 'wechat' ? '见主页二维码' : c.value }}
            </p>
          </div>
          <div class="center mt">
            <button @click="showLost = false">关闭</button>
          </div>
        </div>
      </div>

      <!-- 下拉提示条：下拉超过提示阈值时在顶部提示 -->
      <div v-if="showPullHint" class="pull-hint" :style="{ opacity: hintOpacity }">
        <span>↓ 下拉查看完整照片</span>
      </div>

      <!-- 半透明信息浮条：照片占满首屏时浮在底部 -->
      <div v-if="showFloatBar" class="float-name" :style="{ opacity: floatOpacity }">
        <h1 class="name" :class="nameColor">{{ pet.name }}</h1>
        <span v-if="pet.sex" class="sex" :class="pet.sex">{{ pet.sex === 'male' ? '♂' : '♀' }}</span>
        <span class="age">
          {{ ageText(pet.birth) }}
          <span v-if="pet.birth?.estimated" class="muted">（推测）</span>
        </span>
      </div>

      <!-- 全屏查看完整照片（原图裁切，弹出显示整张） -->
      <div v-if="showFullImage" class="img-lightbox" @click="closeFullImage">
        <img :src="api.photoUrl(pet.id)" alt="完整照片" class="lightbox-img" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.page {
  padding-bottom: 40px;
}
.photo-wrap {
  width: 100%;
  aspect-ratio: 3 / 4;
  background: #f0f0f0;
  overflow: hidden;
}
.photo {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.name-row {
  padding: 14px 16px 4px;
  display: flex;
  align-items: baseline;
  gap: 12px;
}
.name {
  font-size: 26px;
  margin: 0;
}
.name.red {
  color: var(--red);
}
.name.gold {
  color: var(--gold);
}
.name.green {
  color: var(--green);
}
.name.default {
  color: var(--text);
}
.age {
  color: var(--muted);
  font-size: 15px;
}
.sex {
  font-size: 18px;
  font-weight: 600;
}
.sex.male {
  color: #2a7bd6;
}
.sex.female {
  color: #e05fa0;
}
.page :deep(.card) {
  margin: 12px 16px;
}
.sec-title {
  font-size: 16px;
}
.tabs {
  display: flex;
  border: 1px solid var(--line);
  border-radius: 8px;
  overflow: hidden;
  margin-bottom: 10px;
}
.tab {
  flex: 1;
  text-align: center;
  padding: 8px;
  font-size: 14px;
  cursor: pointer;
  color: var(--muted);
}
.tab.active {
  background: var(--brand);
  color: #fff;
}
.rec-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
}
.tag {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 999px;
}
.tag.ok {
  background: #dff3ee;
  color: #1d7a6b;
}
.tag.exp {
  background: #f7dede;
  color: #b23b3b;
}
.vax-block {
  border-top: 1px dashed var(--line);
  padding-top: 10px;
  margin-top: 10px;
}
.vax-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
}
.vax-rec {
  padding: 8px 0;
  border-bottom: 1px solid #f4f4f4;
}
.contact-line {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 0;
  border-bottom: 1px solid #f4f4f4;
}

/* 半透明信息浮条 */
.float-name {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 30;
  display: flex;
  align-items: baseline;
  gap: 12px;
  padding: 16px 16px calc(16px + env(safe-area-inset-bottom, 0px));
  background: linear-gradient(to top, rgba(0, 0, 0, 0.62), rgba(0, 0, 0, 0));
  pointer-events: none;
  will-change: opacity;
}
.float-name .name {
  font-size: 26px;
  margin: 0;
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.55);
}
.float-name .name.default { color: #fff; }
.float-name .name.red { color: #ff8f8f; }
.float-name .name.gold { color: #ffcf6b; }
.float-name .name.green { color: #7fe0c2; }
.float-name .sex { font-size: 18px; font-weight: 600; }
.float-name .sex.male { color: #7db8ff; }
.float-name .sex.female { color: #ff9fca; }
.float-name .age { color: rgba(255, 255, 255, 0.9); font-size: 15px; text-shadow: 0 1px 4px rgba(0, 0, 0, 0.5); }
.float-name .age .muted { color: rgba(255, 255, 255, 0.7); }

/* 顶部下拉提示条 */
.pull-hint {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 40;
  display: flex;
  justify-content: center;
  padding: calc(10px + env(safe-area-inset-top, 0px)) 16px 10px;
  pointer-events: none;
}
.pull-hint span {
  background: rgba(0, 0, 0, 0.66);
  color: #fff;
  font-size: 13px;
  padding: 6px 14px;
  border-radius: 999px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.25);
}

/* 全屏查看完整照片 */
.img-lightbox {
  position: fixed;
  inset: 0;
  z-index: 50;
  background: rgba(0, 0, 0, 0.92);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  cursor: zoom-out;
}
.lightbox-img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border-radius: 6px;
  box-shadow: 0 8px 40px rgba(0, 0, 0, 0.6);
}

/* 阻止原生下拉刷新抢占自定义下拉手势 */
:global(html), :global(body) {
  overscroll-behavior-y: contain;
}
</style>
