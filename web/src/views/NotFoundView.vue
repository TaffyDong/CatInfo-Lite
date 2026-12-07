<script setup lang="ts">
import { useRoute } from 'vue-router';
const route = useRoute();
</script>

<template>
  <div class="wrap center" style="padding: 60px 20px">
    <h2>404</h2>
    <p class="muted">页面不存在</p>
    <router-link to="/">返回首页</router-link>
  </div>
</template>
