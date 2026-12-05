import { startTrashTweet } from './app';

// Guard against double injection (e.g. extension reload while the tab is open).
const KEY = '__trashTweetLoaded';
const w = window as unknown as Record<string, unknown>;
if (!w[KEY]) {
  w[KEY] = true;
  void startTrashTweet();
}
