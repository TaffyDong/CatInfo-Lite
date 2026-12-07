import { defineConfig } from 'vitest/config';

/**
 * server 单元测试配置。
 * 覆盖率仅统计本阶段新增的 API 层文件（app/auth/session/image/util）；
 * 阶段一的 storage/{local,d1}.ts 依赖真实文件系统 / D1 绑定，不在本阶段统计范围。
 */
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html'],
      include: [
        'src/app.ts',
        'src/auth.ts',
        'src/session.ts',
        'src/image.ts',
        'src/util.ts'
      ],
      all: true,
      thresholds: {
        lines: 80,
        functions: 80,
        statements: 80,
        branches: 70
      }
    }
  }
});
