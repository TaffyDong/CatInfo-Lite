<script setup lang="ts">
/** 访客页：该宠物的全部疫苗记录（猫三联 + 狂犬，各最多 4 条）。 */
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isInEffect, computeTripleProgress } from '@catinfo/shared';
import type { VaccinationRecord } from '@catinfo/shared';
import { api } from '../lib/api';

const route = useRoute();
const router = useRouter();

const pet = ref<any>(null);
const notFound = ref(false);
const loadError = ref('');
const nowIso = new Date().toISOString().slice(0, 10);

function padId(raw: string): string {
  return /^\d{1,3}$/.test(raw) ? raw.padStart(3, '0') : raw;
}

onMounted(async () => {
  try {
    pet.value = await api.publicPet(padId(String(route.params.id)));
  } catch (e: unknown) {
    const status = (e as { status?: number }).status;
    if (status === 404) notFound.value = true;
    else loadError.value = (e as Error).message || '加载失败';
  }
});

const isCat = computed(() => pet.value?.species === 'cat');
const triple = computed<any>(() => pet.value?.vaccinations?.triple);
const tripleRecords = computed<VaccinationRecord[]>(() => triple.value?.records ?? []);
const rabiesRecords = computed<VaccinationRecord[]>(() => pet.value?.vaccinations?.rabies ?? []);
const tripleProgress = computed(() => (triple.value ? computeTripleProgress(triple.value) : null));

function validityText(v: { value: number; unit: string } | undefined): string {
  if (!v) return '';
  const u = v.unit === 'day' ? '天' : v.unit === 'month' ? '个月' : '年';
  return `${v.value}${u}`;
}
function inEffectLabel(inEffect: boolean): { text: string; cls: string } {
  return inEffect ? { text: '有效', cls: 'ok' } : { text: '已过期', cls: 'exp' };
}
function recordInEffect(r: VaccinationRecord): boolean {
  return isInEffect(r.date, r.validity, nowIso);
}

/** 最新一条记录的索引：只给最新一条标注有效/过期。 */
function latestIndex(records: VaccinationRecord[]): number {
  let best = -1;
  for (let i = 0; i < records.length; i++) {
    if (best < 0 || records[i].date > records[best].date) best = i;
  }
  return best;
}
const latestTripleIdx = computed(() => latestIndex(tripleRecords.value));
const latestRabiesIdx = computed(() => latestIndex(rabiesRecords.value));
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
      <div class="row head">
        <button class="small ghost" @click="router.push('/' + pet.id)">← 返回</button>
        <h2>{{ pet.name }} · 疫苗记录</h2>
      </div>

      <!-- 猫三联（仅猫） -->
      <div v-if="isCat" class="card">
        <h3 class="sec-title">猫三联</h3>
        <p v-if="triple" class="muted">针次版本：{{ triple.version }} 针 · {{ tripleProgress?.text }}</p>
        <template v-if="tripleRecords.length">
          <div v-for="(r, i) in tripleRecords" :key="'t' + i" class="vax-rec">
            <div class="rec-head">
              <strong>{{ r.date }} · {{ r.drug.name }}</strong>
              <span v-if="i === latestTripleIdx" class="tag" :class="inEffectLabel(recordInEffect(r)).cls">
                {{ inEffectLabel(recordInEffect(r)).text }}
              </span>
            </div>
            <p class="muted" v-if="r.drug.tradeName">商品名：{{ r.drug.tradeName }}</p>
            <p class="muted">生产企业：{{ r.drug.manufacturer }}</p>
            <p class="muted" v-if="r.drug.manufacturerContact">企业联系方式：{{ r.drug.manufacturerContact }}</p>
            <p class="muted">兽药追溯码：{{ r.drug.drugCode }}</p>
            <p class="muted">兽药批号：{{ r.drug.batchNo }}</p>
            <p class="muted">有效期：{{ validityText(r.validity) }}</p>
          </div>
        </template>
        <p v-else class="muted">暂无猫三联记录</p>
      </div>

      <!-- 狂犬疫苗 -->
      <div class="card">
        <h3 class="sec-title">狂犬疫苗</h3>
        <template v-if="rabiesRecords.length">
          <div v-for="(r, i) in rabiesRecords" :key="'r' + i" class="vax-rec">
            <div class="rec-head">
              <strong>{{ r.date }} · {{ r.drug.name }}</strong>
              <span v-if="i === latestRabiesIdx" class="tag" :class="inEffectLabel(recordInEffect(r)).cls">
                {{ inEffectLabel(recordInEffect(r)).text }}
              </span>
            </div>
            <p class="muted" v-if="r.drug.tradeName">商品名：{{ r.drug.tradeName }}</p>
            <p class="muted">生产企业：{{ r.drug.manufacturer }}</p>
            <p class="muted" v-if="r.drug.manufacturerContact">企业联系方式：{{ r.drug.manufacturerContact }}</p>
            <p class="muted">兽药追溯码：{{ r.drug.drugCode }}</p>
            <p class="muted">兽药批号：{{ r.drug.batchNo }}</p>
            <p class="muted">有效期：{{ validityText(r.validity) }}</p>
          </div>
        </template>
        <p v-else class="muted">暂无狂犬疫苗记录</p>
      </div>

      <!-- 底部提示 -->
      <p class="muted tip">提示：猫三联与狂犬疫苗各只保留最近 4 条记录，更早的接种记录不再保存。</p>
    </div>
  </div>
</template>

<style scoped>
.page {
  padding-bottom: 40px;
}
.head {
  padding: 14px 16px 4px;
  gap: 10px;
}
.sec-title {
  font-size: 16px;
}
.vax-rec {
  padding: 8px 0;
  border-bottom: 1px solid #f4f4f4;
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
.page :deep(.card) {
  margin: 12px 16px;
}
.tip {
  margin: 4px 16px 0;
  font-size: 13px;
}
</style>
