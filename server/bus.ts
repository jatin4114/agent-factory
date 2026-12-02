import { EventEmitter } from 'node:events';
import type { ServerEvent } from '../shared/types.ts';

const emitter = new EventEmitter();
emitter.setMaxListeners(100);

export const bus = {
  emit(e: ServerEvent) {
    emitter.emit('event', e);
  },
  on(fn: (e: ServerEvent) => void) {
    emitter.on('event', fn);
    return () => emitter.off('event', fn);
  },
};
