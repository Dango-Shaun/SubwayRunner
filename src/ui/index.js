/** UI 汇总：按层叠顺序创建所有界面模块，main.js 只依赖这一个入口 */
import { createHud } from './hud.js';
import { createStartScreen } from './startScreen.js';
import { createOnboarding } from './onboarding.js';
import { createPauseOverlay } from './pauseOverlay.js';
import { createHelpOverlay } from './helpOverlay.js';
import { createSkinOverlay } from './skinOverlay.js';
import './station.css';

export function createUI(container) {
  // hud 会同时创建 .hud / .vignette / .gameover，先挂最底层
  const hud = createHud(container);
  const start = createStartScreen(container);
  const onboarding = createOnboarding(container);
  const pause = createPauseOverlay(container);
  const help = createHelpOverlay(container);
  const skin = createSkinOverlay(container);
  return { hud, start, onboarding, pause, help, skin };
}
