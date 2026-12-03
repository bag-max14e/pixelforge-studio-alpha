// Backend manager — detects capabilities and picks processing backend.
import { caps, detectCapabilities, gpuLabel, backendLabel } from '../utils/capabilities.js';

let ready = false;

export async function initBackends() {
  await detectCapabilities();
  ready = true;
  return {
    caps,
    gpu: gpuLabel(),
    backend: backendLabel(),
    lowEnd: caps.isLowEnd,
  };
}

export function getBackendInfo() {
  return {
    webgpu: caps.webgpu,
    webgl2: caps.webgl2,
    webcodecs: caps.webcodecs,
    workers: caps.workers,
    offscreen: caps.offscreen,
    wasm: caps.wasm,
    cores: caps.hardwareConcurrency,
    memory: caps.deviceMemory,
    gpu: gpuLabel(),
    backend: backendLabel(),
    lowEnd: caps.isLowEnd,
    imageTypes: caps.supportedImageTypes,
    videoTypes: caps.supportedVideoTypes,
  };
}

export function isReady() { return ready; }