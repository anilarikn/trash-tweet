import { startBurnBlock } from './app';

// Guard against double injection (e.g. extension reload while the tab is open).
const KEY = '__burnblockLoaded';
const w = window as unknown as Record<string, unknown>;
if (!w[KEY]) {
  w[KEY] = true;
  void startBurnBlock();
}
