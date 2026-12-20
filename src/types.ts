export type Watcher = (newValue: any, oldValue: any) => void;

/** @deprecated v2 legacy action signature, kept only for the compat entry typing */
export type ActionFn = (inState: any, inGetters: any, ...args: any[]) => Promise<any> | any;
/** @deprecated v2 legacy getter signature, kept only for the compat entry typing */
export type GetterFn = (inState: any) => any;

export type GetterHelper = {
  get(name: string): any;
  of(mod: string): { state(): any; get(name: string): any };
};

export type ActionCtx<S = any> = {
  state: S;
  getters: Record<string, any>;
  set(patch: Partial<S> | ((prev: S) => Partial<S>)): void;
  setPath(path: string, value: any): void;
  call(path: string, ...args: any[]): any;
};

export type StoreDef<S = any> = {
  name: string;
  state: () => S;
  getters?: Record<string, (state: S, helper: GetterHelper) => any>;
  actions?: Record<string, (ctx: ActionCtx<S>, ...args: any[]) => any>;
  watch?: Record<string, (nv: any, ov: any) => void>;
};

/** 单个 store 模块描述（每个文件导出一个，传给 $defineStore） */
export type StoreModuleDef<S = any, G = any, A = any> = {
  /** 用户手动指定模块名，优先级最高 */
  name?: string;
  state: S | (() => S);
  getters?: G;
  actions?: A;
  watch?: Record<string, Watcher>;
};
