/// <reference types="vite/client" />

interface TwinRuntimeConfig {
  apiBaseUrl?: string;
}

declare global {
  interface Window {
    __TWIN_CONFIG__?: TwinRuntimeConfig;
  }
}

export {};
