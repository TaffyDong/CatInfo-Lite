<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../lib/api';

const route = useRoute();
const router = useRouter();
const pet = ref<any>(null);
const err = ref('');
const busy = ref(false);

const date = ref('');
const place = ref('');

function adminBase(): string {
  return '/' + (window.location.pathname.split('/').filter(Boolean)[0] || 'admin');
}

onMounted(async () => {
  try {
    const r = await api.getPet(String(route.params.id));
    pet.value = (r as { pet: any }).pet;
    if (pet.value?.lost?.isLost) {
      date.value = pet.value.lost.lostAt || '';
      place.value = pet.value.lost.lostLocation || '';
    }
  } catch (e) {
    err.value = (e as Error).message || '加载失败';
  }
});

async function submit() {
  err.value = '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value)) {
    err.value = '请选择走失日期（精确到日）';
    return;
  }
  busy.value = true;
  try {
    await api.markLost(String(route.params.id), { date: date.value, place: place.value });
    router.push(adminBase());
  } catch (e) {
    err.value = (e as Error).message || '提交失败';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="page">
    <div class="row head">
      <button class="small ghost" @click="router.back()">返回</button>
      <h2>标记走失{{ pet ? ' · ' + pet.name : '' }}</h2>
    </div>
    <div class="card col">
      <div class="field">
        <label>走失时间（精确到日）</label>
        <input v-model="date" type="date" />
      </div>
      <div class="field">
        <label>走失地点（自由文本）</label>
        <textarea v-model="place" rows="3" placeholder="如：小区东门附近"></textarea>
      </div>
      <p v-if="err" style="color: var(--red)">{{ err }}</p>
      <button :disabled="busy" @click="submit">{{ busy ? '提交中…' : '确认标记走失' }}</button>
    </div>
  </div>
</template>

<style scoped>
.page {
  padding: 16px;
}
.head {
  margin-bottom: 12px;
  gap: 10px;
}
</style>
