import { QualityPreset } from '../types/settings';

export interface DetectedHardwareInfo {
  gpu: string;
  cores: number;
  memoryGb: number;
  recommendedPreset: Exclude<QualityPreset, 'custom'>;
  reason: string;
}

/**
 * Inspects the active WebGL GPU renderer string, CPU logical core count, and
 * deviceMemory hint to automatically pick a balanced graphics preset on first launch.
 * Users can still override or re-run detection anytime in Settings -> Graphics.
 */
export function detectHardwarePreset(
  gl?: WebGLRenderingContext | WebGL2RenderingContext | null
): DetectedHardwareInfo {
  let rawGpu = 'Unknown GPU';
  if (gl) {
    try {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      if (ext) {
        const unmasked = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
        if (typeof unmasked === 'string' && unmasked.trim()) {
          rawGpu = unmasked.trim();
        }
      }
      if (rawGpu === 'Unknown GPU') {
        const fallback = gl.getParameter(gl.RENDERER);
        if (typeof fallback === 'string' && fallback.trim()) {
          rawGpu = fallback.trim();
        }
      }
    } catch {
      // ignore restricted WebGL debug extension
    }
  }

  // Clean ANGLE wrapper string for compact UI readout
  const cleanGpu = rawGpu
    .replace(/^ANGLE \((?:Apple|Intel|NVIDIA|AMD|Google),\s*/i, '')
    .replace(/,\s*OpenGL.*$/i, '')
    .replace(/Direct3D11.*$/i, '')
    .replace(/\)$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const lower = rawGpu.toLowerCase();
  const cores = Math.max(1, navigator.hardwareConcurrency || 4);
  const memoryGb = Math.max(2, (navigator as any).deviceMemory || (cores >= 8 ? 8 : 4));
  const isMobile = /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || '');

  // Software renderers / very low-spec machines
  if (/swiftshader|llvmpipe|software|mesa offscreen|intel\(r\) hd/i.test(lower) || cores <= 4 && memoryGb <= 4) {
    return {
      gpu: cleanGpu,
      cores,
      memoryGb,
      recommendedPreset: 'low',
      reason: 'Software / entry-level hardware detected',
    };
  }

  // High-end desktop GPUs & flagship Apple Silicon Max/Ultra
  if (
    /rtx\s*(3080|3090|4070|4080|4090|50\d\d)|rx\s*(7800|7900|9070)|m[234]\s*(max|ultra)/i.test(lower)
  ) {
    return {
      gpu: cleanGpu,
      cores,
      memoryGb,
      recommendedPreset: 'max',
      reason: 'Flagship GPU detected',
    };
  }

  // Strong discrete GPUs & Apple Silicon Pro/Max
  if (
    /rtx\s*(2070|2080|3060|3070|4060)|rx\s*(6700|6800|6900|7700)|m[1234]\s*(pro|max)/i.test(lower)
  ) {
    return {
      gpu: cleanGpu,
      cores,
      memoryGb,
      recommendedPreset: 'ultra',
      reason: 'High-performance GPU detected',
    };
  }

  // Generic macOS "Apple GPU" (Safari/Chrome often hide the exact M-series tier)
  if (!isMobile && /apple gpu/i.test(lower)) {
    return {
      gpu: cleanGpu,
      cores,
      memoryGb,
      recommendedPreset: cores >= 10 ? 'ultra' : cores >= 8 ? 'high' : 'medium',
      reason: `Apple Silicon (${cores} cores)`,
    };
  }

  // Base Apple Silicon & mid-range discrete GPUs
  if (
    !isMobile &&
    /apple m[1-5]|gtx\s*(1070|1080|1660)|rtx\s*(2060|3050)|rx\s*(5600|5700|6600|7600)|radeon pro/i.test(lower)
  ) {
    return {
      gpu: cleanGpu,
      cores,
      memoryGb,
      recommendedPreset: 'high',
      reason: 'Mid-to-high range GPU detected',
    };
  }

  // Mobile, integrated Intel Iris/UHD, Radeon Vega/Graphics, older GTX 1050/1060
  if (isMobile || /intel|iris|uhd|vega|radeon\(tm\) graphics|gtx\s*(1050|1060|9\d\d)/i.test(lower)) {
    return {
      gpu: cleanGpu,
      cores,
      memoryGb,
      recommendedPreset: isMobile && cores <= 6 ? 'low' : 'medium',
      reason: isMobile ? 'Mobile GPU detected' : 'Integrated / mainstream GPU detected',
    };
  }

  return {
    gpu: cleanGpu,
    cores,
    memoryGb,
    recommendedPreset: cores >= 12 ? 'high' : 'medium',
    reason: `Balanced preset (${cores} CPU threads)`,
  };
}
