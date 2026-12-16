import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Relative asset paths so the built app works from any folder or file host.
  base: './',
  // Listen on IPv4 so VS Code's dev-container port forwarding can reach it
  // (Node resolves 'localhost' to IPv6 ::1 only).
  server: { host: '127.0.0.1' },
});
