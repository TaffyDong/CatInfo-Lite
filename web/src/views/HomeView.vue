<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '../lib/api';

const router = useRouter();
const idInput = ref('');
const errorMsg = ref('');
const modal = ref(false);
const busy = ref(false);

function showError(msg: string) {
  errorMsg.value = msg;
  modal.value = true;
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
</script>

<template>
  <div class="home">
    <div class="hero">
      <div class="paw">🐾</div>
      <h1>catinfo lite</h1>
      <p class="muted">每只毛孩子都有一张专属身份证</p>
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

    <div v-if="modal" class="overlay" @click.self="modal = false">
      <div class="modal center">
        <p style="font-size: 16px; margin: 8px 0 18px">{{ errorMsg }}</p>
        <button @click="modal = false">知道了</button>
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
</style>
