/**
 * What a browser says about the computer, as a help with filling in the form. It stays on the page: only what the person leaves in the form can be sent.
 * Checked 2027-01-02 in Mozilla's browser data: memory comes only from Chrome and Edge, rounded to 2, 4, 8, 16 or 32 since version 147 and capped at 8 before.
 * No browser tells a graphics card's memory or the free disk space. Safari hides the chip, and Firefox names only a similar card.
 */
import { APPLE_CHIPS } from '../../src/guide/fit.ts';
import type { AppleChip, Computer } from '../../src/guide/fit.ts';

export interface Facts { system: Computer['system']; chip?: AppleChip; /** As reported, in GB. */ memory?: number; /** The report can be trusted to be about right, and not just the most the browser will say. */ sure?: boolean; /** A separate graphics card, by name. Shown on the page only. */ card?: string }
export function facts(agent: string, memory: number | undefined, renderer: string): Facts {
  const system = /Macintosh|Mac OS X/.test(agent) && !/iPhone|iPad/.test(agent) ? 'mac' : /Windows/.test(agent) ? 'windows' : 'other';
  const version = Number(/Chrome\/(\d+)/.exec(agent)?.[1] ?? 0), most = version >= 147 ? 32 : 8;
  const named = /Apple M(\d+)(?: (Pro|Max|Ultra))?(?!.*or similar)/.exec(renderer), id = named && `m${named[1]}${named[2] ? ` ${named[2].toLowerCase()}` : ''}`;
  const chip = system === 'mac' ? APPLE_CHIPS.find(c => c === id) : undefined;
  const card = system === 'mac' || /or similar/.test(renderer) ? undefined : /((?:NVIDIA |GeForce |Quadro |RTX )[\w ]*\d[\w ]*|Radeon (?:RX|PRO|VII)[\w ]*|Arc\S* (?:Pro )?[AB]\d+)/i.exec(renderer)?.[1]?.replace(/ (?:Direct3D|OpenGL|Vulkan|PCIe).*$/i, '').trim();
  return { system, ...(chip && { chip }), ...(memory && { memory, sure: memory < most }), ...(card && { card }) };
}
/** The name of the graphics chip. Empty when the browser won't say. */
export function renderer(): string {
  try {
    const gl = document.createElement('canvas').getContext('webgl'), more = gl?.getExtension('WEBGL_debug_renderer_info');
    return gl && more ? String(gl.getParameter(more.UNMASKED_RENDERER_WEBGL)) : '';
  } catch { return '' }
}
