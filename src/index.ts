import './compat';
import { registry, batch, dispatch } from './store';
import { defineStore } from './define';
import { useStore } from './react';
import type { StoreModuleDef } from './types';

export { defineStore, useStore, batch, dispatch, registry };
export { Store } from './store';
export type { StoreDef, GetterHelper, ActionCtx, StoreModuleDef } from './types';
export type { StoreHandle } from './define';
export type { Watcher } from './types';

declare global {
  interface NxStatic {
    // `actions` must stay loosely typed here: the two contract test files rely on
    // `this.profile` inside legacy actions, which needs a contextual `any`.
    $defineStore(inDescriptor: StoreModuleDef, inAutoName?: string): StoreModuleDef;
    $registerStores(inModules: Record<string, any>): Record<string, StoreModuleDef>;
    $get(inPath?: string, inDefault?: any): any;
    $set(inPath: string, inValue: any): void;
    $call(inPath: string, ...inArgs: any[]): any;
    $use(inPath: string, inDefault?: any): any;
    $resetStore(): void;
  }
}
