import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      hush: path.resolve(__dirname, './hush-web-entry.ts'),
      'react-native': path.resolve(__dirname, './react-native-stub.ts'),
    },
  },
});
