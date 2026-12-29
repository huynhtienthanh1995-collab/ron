import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'
export default defineConfig({
  resolve: { alias: { '@shared': resolve('src/shared') } },
  // Băm mật khẩu và ghi file trên máy Windows của GitHub chậm gấp nhiều lần: có bài đạt sát mức 5 giây mặc định.
  test: { testTimeout: 20000, include: ['tests/**/*.test.ts'] }
})
