import { LAUNCHER_ICONS, type Launcher } from '../shared/launcher.ts';

const SVG = 'http://www.w3.org/2000/svg';

export function launcherIcon(icon: Launcher['icon']): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of LAUNCHER_ICONS[icon].paths) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

/** The round or pill-shaped button in the corner. Its accessible name is always the text, even when only the icon shows. */
export function launcherButton(launcher: Launcher): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `launcher ${launcher.style} ${launcher.side}`;
  button.setAttribute('aria-label', launcher.text);
  if (launcher.style !== 'text') button.append(launcherIcon(launcher.icon));
  if (launcher.style !== 'icon') button.append(Object.assign(document.createElement('span'), { textContent: launcher.text }));
  return button;
}
