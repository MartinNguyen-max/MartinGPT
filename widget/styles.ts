export const styles = `
:host { all: initial; }
* { box-sizing: border-box; }
.chat, .launcher { font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1c2b27; }
.chat { display: flex; flex-direction: column; height: 100%; background: #fff; overflow: hidden; }
button, input, textarea { font: inherit; color: inherit; }
button { cursor: pointer; }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
header :focus-visible { outline-color: var(--on-accent); }

header { display: flex; align-items: center; gap: 12px; padding: 14px 16px; background: var(--accent); color: var(--on-accent); }
header div { flex: 1; min-width: 0; }
header strong { display: block; font-size: 17px; line-height: 1.25; }
header span { display: block; font-size: 14px; line-height: 1.35; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
header button { border: 0; background: none; color: inherit; width: 40px; height: 40px; border-radius: 8px; font-size: 24px; line-height: 1; }

.log { flex: 1; overflow-y: auto; padding: 18px 16px 8px; display: flex; flex-direction: column; gap: 10px; overscroll-behavior: contain; }
.msg { max-width: 86%; padding: 10px 14px; border-radius: 16px; white-space: pre-wrap; overflow-wrap: anywhere; }
.bot { align-self: flex-start; background: #eef2f1; border-bottom-left-radius: 4px; }
.user { align-self: flex-end; background: var(--accent); color: var(--on-accent); border-bottom-right-radius: 4px; }
.msg a { color: inherit; }
.feedback { align-self: flex-start; display: flex; align-items: center; gap: 4px; margin: -2px 0 0 4px; font-size: 14px; color: #52635e; }
.feedback button { border: 1px solid #d5dcda; background: #fff; border-radius: 999px; padding: 2px 9px; font-size: 15px; cursor: pointer; line-height: 1.4; }
.feedback button:hover, .feedback button:focus-visible { border-color: #52635e; }
.sources { align-self: flex-start; max-width: 86%; margin: -4px 0 0 4px; font-size: 14px; color: #52635e; }
.sources a { color: #2f4a43; }
.wait { width: 132px; padding: 14px; }
.bar { display: block; height: 6px; border-radius: 3px; background: #d5dedb; overflow: hidden; }
.bar i { display: block; height: 100%; width: 0; border-radius: inherit; background: var(--accent); transition: width .3s ease-out; }

.choices { display: grid; gap: 6px; align-self: stretch; }
.choice { border: 1.5px solid #c9d4d0; background: #fff; border-radius: 12px; padding: 9px 14px; font-size: 15px; text-align: left; }
.choice:hover { border-color: var(--accent); background: #f6f8f7; }
.navs { display: flex; flex-wrap: wrap; gap: 4px 16px; padding: 4px 2px 0; }
.nav { border: 0; background: none; padding: 4px 0; font-size: 14px; color: #52635e; text-decoration: underline; text-underline-offset: 3px; }
.nav:hover { color: #1c2b27; }

.suggestions { display: flex; flex-wrap: wrap; gap: 8px; }
.suggestions button { border: 1.5px solid #b9c6c2; background: #fff; border-radius: 999px; padding: 7px 14px; font-size: 15px; text-align: left; }
.suggestions button:hover { border-color: var(--accent); }

.lead { align-self: stretch; display: grid; gap: 8px; padding: 14px; border: 1.5px solid #b9c6c2; border-radius: 12px; }
.lead label { font-size: 14px; display: grid; gap: 4px; }
.lead input, .lead textarea { width: 100%; border: 1.5px solid #7d8f89; border-radius: 8px; padding: 9px 11px; background: #fff; }
.lead textarea { resize: vertical; min-height: 64px; }
.lead button { border: 0; border-radius: 8px; padding: 10px 14px; font-weight: 600; background: var(--accent); color: var(--on-accent); }
.lead button:disabled { opacity: .6; }
.error { color: #9c2219; font-size: 15px; margin: 0; }

form.ask { display: flex; gap: 8px; padding: 10px 12px; border-top: 1px solid #d8e0dd; }
form.ask input { flex: 1; min-width: 0; border: 1.5px solid #7d8f89; border-radius: 10px; padding: 10px 12px; }
form.ask button { border: 0; border-radius: 10px; padding: 0 16px; font-weight: 600; background: var(--accent); color: var(--on-accent); }
footer { padding: 0 14px 10px; font-size: 13px; line-height: 1.4; color: #52635e; }
footer a { color: inherit; }

.launcher {
  position: fixed; right: 20px; bottom: 20px; z-index: 2147483000; display: flex; align-items: center; gap: 9px;
  border: 0; border-radius: 999px; padding: 0 22px; height: 56px; background: var(--accent); color: var(--on-accent);
  font-weight: 600; box-shadow: 0 4px 18px rgb(0 0 0 / .28); transition: transform .15s;
}
.launcher:hover { transform: translateY(-2px); }
.launcher.both { padding-left: 17px; }
.launcher.icon { width: 60px; height: 60px; padding: 0; justify-content: center; }
.launcher svg { width: 26px; height: 26px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; flex: none; }
.launcher.left, .panel.left { right: auto; left: 20px; }
@media (prefers-reduced-motion: reduce) { .launcher { transition: none; } }
.panel { position: fixed; right: 20px; bottom: 20px; z-index: 2147483000; width: 390px; height: min(640px, calc(100dvh - 40px)); border-radius: 16px; overflow: hidden; box-shadow: 0 10px 44px rgb(0 0 0 / .3); }
[hidden] { display: none !important; }
@media (max-width: 480px) { .panel { inset: 0; width: 100%; height: 100dvh; border-radius: 0; } }
`;
