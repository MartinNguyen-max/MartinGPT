/** The button that opens the chat on the customer's site. */
export type LauncherStyle = 'both' | 'icon' | 'text';
export type LauncherIcon = 'chat' | 'dots' | 'question' | 'mail' | 'smile';
export type LauncherSide = 'right' | 'left';

export interface Launcher {
  style: LauncherStyle;
  icon: LauncherIcon;
  text: string;
  side: LauncherSide;
}

export const DEFAULT_LAUNCHER: Launcher = { style: 'both', icon: 'chat', text: 'Spørg os', side: 'right' };

export const LAUNCHER_STYLES: [LauncherStyle, string][] = [['both', 'Ikon og tekst'], ['icon', 'Kun ikon'], ['text', 'Kun tekst']];

/** 24 × 24 outline icons, drawn with the text colour. */
export const LAUNCHER_ICONS: Record<LauncherIcon, { label: string; paths: string[] }> = {
  chat: { label: 'Taleboble', paths: ['M21 11.5a8.5 8.5 0 0 1-12.4 7.6L3.5 20.5l1.4-4.7A8.5 8.5 0 1 1 21 11.5Z'] },
  dots: { label: 'Taleboble med prikker', paths: ['M21 11.5a8.5 8.5 0 0 1-12.4 7.6L3.5 20.5l1.4-4.7A8.5 8.5 0 1 1 21 11.5Z', 'M8 11.5h.01M12.5 11.5h.01M17 11.5h.01'] },
  question: { label: 'Spørgsmålstegn', paths: ['M12 21.5a9.5 9.5 0 1 0 0-19 9.5 9.5 0 0 0 0 19Z', 'M9.2 9.2a2.9 2.9 0 0 1 5.6 1c0 1.9-2.8 2.7-2.8 2.7', 'M12 17h.01'] },
  mail: { label: 'Brev', paths: ['M3.5 6.5h17v11h-17z', 'm3.5 7.5 8.5 6 8.5-6'] },
  smile: { label: 'Smil', paths: ['M12 21.5a9.5 9.5 0 1 0 0-19 9.5 9.5 0 0 0 0 19Z', 'M8.5 14.5s1.3 1.8 3.5 1.8 3.5-1.8 3.5-1.8', 'M9 9.5h.01M15 9.5h.01'] },
};

/** Settings saved before the launcher could be chosen, or with fields missing, fall back to the defaults. */
export function readLauncher(value: unknown): Launcher {
  const saved = (value && typeof value === 'object' ? value : {}) as Partial<Launcher>;
  return {
    style: LAUNCHER_STYLES.some(([s]) => s === saved.style) ? saved.style! : DEFAULT_LAUNCHER.style,
    icon: saved.icon && saved.icon in LAUNCHER_ICONS ? saved.icon : DEFAULT_LAUNCHER.icon,
    text: typeof saved.text === 'string' && saved.text.trim() ? saved.text.trim().slice(0, 24) : DEFAULT_LAUNCHER.text,
    side: saved.side === 'left' ? 'left' : 'right',
  };
}
