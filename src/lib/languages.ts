export const HELPER_LANGUAGES = [
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Español' },
  { id: 'pt', label: 'Português' },
  { id: 'zh', label: '中文' },
  { id: 'ru', label: 'Русский' },
  { id: 'tl', label: 'Tagalog' },
  { id: 'pl', label: 'Polski' },
  { id: 'fr', label: 'Français' },
  { id: 'ko', label: '한국어' },
] as const;

export type HelperLanguage = (typeof HELPER_LANGUAGES)[number]['id'];

const LANGUAGE_IDS = new Set<string>(HELPER_LANGUAGES.map((row) => row.id));

export function isHelperLanguage(value: string): value is HelperLanguage {
  return LANGUAGE_IDS.has(value);
}

export function languageLabel(id: string): string {
  return HELPER_LANGUAGES.find((row) => row.id === id)?.label ?? 'English';
}

type PacketCopy = {
  packet: string;
  chat: string;
  entry: string;
  wifi: string;
  notes: string;
  openChat: string;
  welcome: string;
};

const COPY: Record<HelperLanguage, PacketCopy> = {
  en: { packet: 'Home packet', chat: 'Chat', entry: 'How to get in', wifi: 'Wi-Fi', notes: 'Notes for you', openChat: 'Open chat', welcome: 'Welcome. Here is what you need for this home.' },
  es: { packet: 'Paquete de la casa', chat: 'Chat', entry: 'Cómo entrar', wifi: 'Wi-Fi', notes: 'Notas para ti', openChat: 'Abrir chat', welcome: 'Bienvenida. Esto es lo que necesitas para esta casa.' },
  pt: { packet: 'Pacote da casa', chat: 'Chat', entry: 'Como entrar', wifi: 'Wi-Fi', notes: 'Notas para você', openChat: 'Abrir chat', welcome: 'Bem-vinda. Isto é o que você precisa para esta casa.' },
  zh: { packet: '住宅手册', chat: '聊天', entry: '如何进入', wifi: '无线网络', notes: '给你的备注', openChat: '打开聊天', welcome: '欢迎。这是这所房子你需要知道的内容。' },
  ru: { packet: 'Памятка по дому', chat: 'Чат', entry: 'Как войти', wifi: 'Wi-Fi', notes: 'Заметки для вас', openChat: 'Открыть чат', welcome: 'Добро пожаловать. Здесь всё, что нужно для этого дома.' },
  tl: { packet: 'Gabay sa bahay', chat: 'Chat', entry: 'Paano pumasok', wifi: 'Wi-Fi', notes: 'Mga tala para sa iyo', openChat: 'Buksan ang chat', welcome: 'Maligayang pagdating. Ito ang kailangan mo para sa bahay na ito.' },
  pl: { packet: 'Pakiet domu', chat: 'Czat', entry: 'Jak wejść', wifi: 'Wi-Fi', notes: 'Notatki dla Ciebie', openChat: 'Otwórz czat', welcome: 'Witamy. Oto, czego potrzebujesz w tym domu.' },
  fr: { packet: 'Dossier de la maison', chat: 'Discussion', entry: 'Comment entrer', wifi: 'Wi-Fi', notes: 'Notes pour vous', openChat: 'Ouvrir la discussion', welcome: 'Bienvenue. Voici ce dont vous avez besoin pour cette maison.' },
  ko: { packet: '홈 패킷', chat: '채팅', entry: '들어가는 방법', wifi: '와이파이', notes: '회원님을 위한 메모', openChat: '채팅 열기', welcome: '환영합니다. 이 집에 필요한 내용입니다.' },
};

export function packetCopy(language: string): PacketCopy {
  return COPY[isHelperLanguage(language) ? language : 'en'];
}
