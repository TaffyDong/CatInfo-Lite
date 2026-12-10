<script setup lang="ts">
// 根组件：承载路由视图 + 全局浮窗提示 + 全局样式。
import { toast } from './lib/toast';
</script>

<template>
  <router-view />
  <transition name="toast-fade">
    <div v-if="toast.visible" class="global-toast" :class="toast.type">{{ toast.message }}</div>
  </transition>
</template>

<style>
:root {
  --brand: #f4a261;
  --brand-deep: #e76f51;
  --brand-rgb: 244, 162, 97;
  --text: #2b2b2b;
  --muted: #8a8a8a;
  --line: #ececec;
  --bg: #fafafa;
  --radius: 12px;
  --red: #e63946;
  --gold: #d4a017;
  --green: #2a9d8f;
  --yellow: #f4d35e;
  --white: #f5f5f5;
}
* {
  box-sizing: border-box;
}
html,
body {
  margin: 0;
  padding: 0;
  background: var(--bg);
  color: var(--text);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB',
    'Microsoft YaHei', sans-serif;
  -webkit-font-smoothing: antialiased;
}
#app {
  max-width: 520px;
  margin: 0 auto;
  min-height: 100vh;
  background: #fff;
}
a {
  color: var(--brand-deep);
}
button {
  font-family: inherit;
  cursor: pointer;
  border: none;
  border-radius: 8px;
  padding: 10px 16px;
  font-size: 15px;
  background: var(--brand);
  color: #fff;
  transition: filter 0.15s;
}
button:hover {
  filter: brightness(0.96);
}
button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
button.ghost {
  background: #fff;
  color: var(--brand-deep);
  border: 1px solid var(--brand);
}
button.danger {
  background: var(--red);
}
button.small {
  padding: 6px 10px;
  font-size: 13px;
}
input,
select,
textarea {
  font-family: inherit;
  font-size: 15px;
  padding: 9px 11px;
  border: 1px solid var(--line);
  border-radius: 8px;
  width: 100%;
  background: #fff;
  color: var(--text);
}
input:focus,
select:focus,
textarea:focus {
  outline: none;
  border-color: var(--brand);
}
label {
  font-size: 14px;
  color: var(--muted);
}
h1,
h2,
h3 {
  margin: 0;
}
.card {
  background: #fff;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  padding: 16px;
  margin-bottom: 14px;
}
.row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.row.wrap {
  flex-wrap: wrap;
}
.col {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.spacer {
  flex: 1;
}
.muted {
  color: var(--muted);
  font-size: 13px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.center {
  text-align: center;
}
.mt {
  margin-top: 12px;
}
.hidden {
  display: none;
}
/* 色块 */
.chip {
  display: inline-block;
  padding: 6px 14px;
  border-radius: 999px;
  font-size: 14px;
  color: #000;
  font-weight: 600;
}
.chip.green {
  background: #bfe3dd;
}
.chip.yellow {
  background: #fbeaa5;
}
.chip.white {
  background: var(--white);
  border: 1px solid var(--line);
}
.chip.red {
  background: #f7c1c4;
}
/* 姓名颜色 */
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
/* 通用遮罩弹窗 */
.overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  z-index: 50;
}
.modal {
  background: #fff;
  border-radius: 14px;
  padding: 20px;
  width: 100%;
  max-width: 380px;
}
/* 全局浮窗 toast */
.global-toast {
  position: fixed;
  top: 16px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 9999;
  color: #fff;
  padding: 10px 20px;
  border-radius: 10px;
  font-size: 15px;
  line-height: 1.4;
  text-align: center;
  max-width: 90%;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
}
.global-toast.success {
  background: #2e7d32;
}
.global-toast.error {
  background: #d32f2f;
}
.toast-fade-enter-active,
.toast-fade-leave-active {
  transition: opacity 0.25s ease, transform 0.25s ease;
}
.toast-fade-enter-from,
.toast-fade-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(-8px);
}
</style>
