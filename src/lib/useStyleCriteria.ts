import { useSyncExternalStore } from 'react';
import { getStyleCriteria, subscribeStyleCriteria } from './styleCriteria';

/** Subscribe a component to the local style-criteria settings. */
export function useStyleCriteria() {
  return useSyncExternalStore(subscribeStyleCriteria, getStyleCriteria, getStyleCriteria);
}
