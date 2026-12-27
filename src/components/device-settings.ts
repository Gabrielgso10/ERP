"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_DEVICE_SETTINGS, parseDeviceSettings, type DeviceSettings } from "@/lib/device-settings";

const KEY = "aparelhos";
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: DeviceSettings } = { raw: null, value: DEFAULT_DEVICE_SETTINGS };

export function getDeviceSettings(): DeviceSettings {
  let raw = cache.raw;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    // Navegador sem armazenamento: vale o que foi escolhido nesta visita.
  }
  if (raw !== cache.raw) cache = { raw, value: parseDeviceSettings(raw) };
  return cache.value;
}

export function updateDeviceSettings(patch: Partial<DeviceSettings>) {
  const value = { ...getDeviceSettings(), ...patch };
  const raw = JSON.stringify(value);
  cache = { raw, value };
  try {
    localStorage.setItem(KEY, raw);
  } catch {
    // Idem: segue valendo até fechar a aba.
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function useDeviceSettings(): DeviceSettings {
  return useSyncExternalStore(subscribe, getDeviceSettings, () => DEFAULT_DEVICE_SETTINGS);
}
