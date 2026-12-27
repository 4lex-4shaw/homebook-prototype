import { isHelperLanguage, type HelperLanguage } from './languages';
import { supabase } from './supabaseClient';

export const TRANSLATE_CACHE_KEY = 'homebook.translate.v1';

export interface TranslateRequest {
  text: string;
  from: string;
  to: string;
  homeId?: string;
}

export interface TranslateResult {
  text: string;
  translated: string;
  from: string;
  to: string;
  cached: boolean;
  fallback: boolean;
}

type CacheMap = Record<string, string>;

const DEMO_ES: Record<string, string> = {
  'Street door and buzzer': 'Puerta de la calle y portero',
  'The street door code is 1948#. Then buzz 4B — I\'ll hear it if I\'m home. After 4pm on weekdays, and all weekend, the desk is empty, so use the code and come straight up. Please don\'t prop the street door.':
    'El código de la puerta es 1948#. Luego llama al 4B. Después de las 4pm entre semana, y todo el fin de semana, no hay portero: usa el código y sube. No dejes la puerta abierta.',
  'Spare key in the lockbox': 'Llave de repuesto en la caja',
  'Wi-Fi': 'Wi-Fi',
  'Network: ChenNest. Password: marigold-22, all lower case. If a video call stutters, ChenGuest / guest22 is the older router and it\'s fine for maps and music.':
    'Red: ChenNest. Contraseña: marigold-22, todo en minúsculas. Si una videollamada se corta, ChenGuest / guest22 es el router viejo y sirve para mapas y música.',
  'If something goes wrong': 'Si algo sale mal',
  'Please always wipe the espresso machine with a dry cloth only. The steam wand spots if it\'s wet.':
    'Limpia siempre la máquina de espresso solo con un paño seco. La varilla de vapor se mancha si está mojada.',
  'Thank you for today. The fiddle leaf looks happier than I left it.':
    'Gracias por hoy. El ficus se ve más contento que cuando lo dejé.',
  'Running a few minutes late tomorrow — the train sat at Bedford. I\'ll still do the full three hours.':
    'Mañana llego unos minutos tarde: el tren se detuvo en Bedford. Igual haré las tres horas completas.',
  'Dry cloth only. I won\'t run the dishwasher if it\'s half empty either.':
    'Solo paño seco. Tampoco pondré el lavavajillas si está a medias.',
  'Soil was dry an inch down, so it got one cup. Blinds are half down.':
    'La tierra estaba seca un dedo abajo, así que le di una taza. Las persianas quedaron a media altura.',
  'Wipe with a dry cloth only. The steam wand spots if it is wet.':
    'Limpia solo con un paño seco. La varilla de vapor se mancha si está mojada.',
  'Blue harness on the hook. Collar is for the tag only.':
    'El arnés azul está en el gancho. El collar es solo para la placa.',
  'Black box on the stairwell railing, just past 4B.':
    'Caja negra en la baranda de la escalera, justo después del 4B.',
  'Espresso': 'Espresso',
  'Lockbox': 'Caja de llaves',
  'Kitchen': 'Cocina',
  'Entry': 'Entrada',
  'Pets': 'Mascotas',
  'Plants': 'Plantas',
  'Laundry': 'Lavandería',
  'Piano': 'Piano',
  'Street door, buzzer, and the spare key.': 'Puerta, portero y llave de repuesto.',
  'Espresso, dishes, and the dry-cloth rule.': 'Espresso, platos y la regla del paño seco.',
};

const DEMO_TABLES: Record<string, Record<string, string>> = {
  es: DEMO_ES,
  pt: {
    'Wi-Fi': 'Wi-Fi',
    Kitchen: 'Cozinha',
    Entry: 'Entrada',
    'Thank you for today. The fiddle leaf looks happier than I left it.':
      'Obrigada por hoje. A figueira está mais feliz do que eu deixei.',
  },
  fr: {
    'Wi-Fi': 'Wi-Fi',
    Kitchen: 'Cuisine',
    Entry: 'Entrée',
    'Thank you for today. The fiddle leaf looks happier than I left it.':
      'Merci pour aujourd’hui. Le ficus a l’air plus heureux que lorsque je l’ai laissé.',
  },
  zh: {
    'Wi-Fi': '无线网络',
    Kitchen: '厨房',
    Entry: '入口',
    'Thank you for today. The fiddle leaf looks happier than I left it.':
      '谢谢你今天的帮忙。琴叶榕看起来比我离开时更精神。',
  },
};

export function cacheKey(text: string, from: string, to: string): string {
  return `${from}|${to}|${text}`;
}

// TODO(NATIVE_APP_MIGRATION): LOCAL_CACHE_OPTIMIZATION — Translation results are cached in localStorage. Native app can keep a server or on-device cache that is not the home source of truth.
export function readTranslateCache(storage: Pick<Storage, 'getItem'> = localStorage): CacheMap {
  try {
    const parsed = JSON.parse(storage.getItem(TRANSLATE_CACHE_KEY) ?? '{}') as CacheMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeTranslateCache(cache: CacheMap, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(TRANSLATE_CACHE_KEY, JSON.stringify(cache));
}

export function demoTranslate(text: string, to: string): string | null {
  const table = DEMO_TABLES[to];
  if (!table) return null;
  return table[text] ?? null;
}

export function translateLocal(input: TranslateRequest, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): TranslateResult {
  const from = input.from || 'en';
  const to = isHelperLanguage(input.to) ? input.to : 'en';
  if (!input.text.trim() || from === to) {
    return { text: input.text, translated: input.text, from, to, cached: false, fallback: false };
  }
  const cache = readTranslateCache(storage);
  const key = cacheKey(input.text, from, to);
  if (cache[key]) {
    return { text: input.text, translated: cache[key], from, to, cached: true, fallback: false };
  }
  const demo = demoTranslate(input.text, to);
  const translated = demo ?? input.text;
  if (demo) {
    cache[key] = demo;
    writeTranslateCache(cache, storage);
  }
  return { text: input.text, translated, from, to, cached: false, fallback: !demo };
}

export async function translateContent(
  input: TranslateRequest,
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage,
): Promise<TranslateResult> {
  const local = translateLocal(input, storage);
  if (local.cached || !local.fallback) return local;
  try {
    const { data, error } = await supabase.functions.invoke('translate-content', {
      body: { text: input.text, from: input.from || 'en', to: input.to, homeId: input.homeId ?? '' },
    });
    if (error || !data || typeof data !== 'object') return local;
    const translated = typeof (data as { translated?: string }).translated === 'string'
      ? (data as { translated: string }).translated
      : '';
    if (!translated || translated === input.text) return local;
    const cache = readTranslateCache(storage);
    cache[cacheKey(input.text, input.from || 'en', input.to)] = translated;
    writeTranslateCache(cache, storage);
    return { text: input.text, translated, from: input.from || 'en', to: input.to, cached: false, fallback: false };
  } catch {
    return local;
  }
}

export function helperLanguageFor(providerId: string, stored?: string): HelperLanguage {
  if (stored && isHelperLanguage(stored)) return stored;
  if (providerId === 'sp-maria') return 'es';
  return 'en';
}

export function needsTranslation(from: string, to: string): boolean {
  return Boolean(from && to && from !== to);
}
