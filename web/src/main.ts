import './styles.css';
import { HostBridge } from './bridge/HostBridge';
import { SceneManager } from './engine/SceneManager';

function bootstrap(): void {
  const canvas = document.getElementById('wallpaper-canvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui-root');
  if (!canvas || !uiRoot) {
    throw new Error('缺少必需的画布或 UI 容器节点');
  }

  const bridge = new HostBridge();
  const scene = new SceneManager(canvas, uiRoot, bridge);
  scene.start();

  // 暴露调试钩子，便于开发检查
  (window as unknown as Record<string, unknown>).__WINTERGLOW__ = scene;
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
