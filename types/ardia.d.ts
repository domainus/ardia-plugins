// Ambient module declarations for Ardia Browser Manifest v3 plugin host APIs

declare module "ardia/ui" {
  export interface StateSetter<T> {
    (next: T | ((prev: T) => T)): void;
  }
  export interface RefObject<T> {
    current: T;
  }
  export interface ViewContext<_P = Record<string, unknown>> {
    useState<T>(initial: T | (() => T)): [T, StateSetter<T>];
    useRef<T>(initial: T): RefObject<T>;
  }
}

declare module "ardia/widgets" {
  export function Icon(props: {
    name: string;
    size?: number;
    color?: string;
  }): unknown;
  export function Animated(props: {
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    opacity?: number;
    radius?: number;
    fill?: string;
    durationMs?: number;
    easing?: "linear" | "ease-out" | "ease-in-out" | "spring";
    stiffness?: number;
    damping?: number;
    onSettle?: () => void;
    class?: string;
    key?: string | number;
    children?: unknown;
  }): unknown;
  export function NativeSlot(props?: { name?: string }): unknown;
  export function TextInput(props: {
    value?: string;
    placeholder?: string;
    class?: string;
    onChange?: (value: unknown) => void;
    onSubmit?: (value: unknown) => void;
  }): unknown;
}

declare module "ardia/fs" {
  export interface FsPaths {
    storageDir?: string;
    pluginDir?: string;
    homeDir?: string | null;
    dataDir?: string | null;
    configDir?: string | null;
    downloadsDir?: string;
  }
  export interface FsStat {
    kind: string;
    size: number;
    modified: number | null;
    created: number | null;
    readonly: boolean;
  }
  export interface EventStream<T> {
    on(handler: (event: T) => void): () => void;
  }
  export function paths(): FsPaths;
  export function readText(path: string): Promise<string>;
  export function readBase64(path: string): Promise<string>;
  export function stat(path: string): Promise<FsStat>;
  export function writeText(path: string, content: string): Promise<void>;
  export function exists(path: string): Promise<boolean>;
  export function rename(from: string, to: string): Promise<void>;
  export function watch(path: string): Promise<number>;
  export function unwatch(id: number): Promise<void>;
  export const changed: EventStream<{ id: number; kind: string }>;
}

declare module "ardia/tabs" {
  export interface TabInfo {
    id: string;
    windowId: string;
    url: string;
    title: string;
    profile: string;
    active: boolean;
    pinned: boolean;
    groupId: string | null;
    private: boolean;
    discarded?: boolean;
    asleep?: boolean;
    unloaded?: boolean;
    lastActiveAt: number;
  }
  export interface EventStream<T> {
    on(handler: (event: T) => void): () => void;
  }
  export function list(): TabInfo[];
  export function active(): TabInfo | null;
  export function open(
    url: string,
    options?: {
      background?: boolean;
      windowId?: string;
      profile?: string;
      index?: number;
      after?: string;
      pin?: "tile" | "row" | boolean;
      opensSplit?: boolean;
    },
  ): Promise<string | null>;
  export const opened: EventStream<TabInfo>;
  export const updated: EventStream<Partial<TabInfo>>;
  export const closed: EventStream<{ id?: string } | string>;
  export const activeChanged: EventStream<TabInfo | null>;
}

declare module "ardia/browser" {
  export function call(method: string, params?: Record<string, unknown>): Promise<unknown>;
  export function methods(): Promise<string[]>;
}

declare module "ardia/net" {
  export interface FetchOptions {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    bodyBase64?: string;
    timeoutMs?: number;
    encoding?: "utf8" | "base64";
  }
  export interface FetchResponse {
    status: number;
    headers?: Record<string, string>;
    body?: string;
  }
  export function fetch(url: string, options?: FetchOptions): Promise<FetchResponse>;
}

declare module "ardia/chrome" {
  export interface EventStream<T> {
    on(handler: (event: T) => void): () => void;
  }
  export interface RegisterSlotOptions {
    slot: string;
    key?: string;
    mode?: "prepend" | "append" | "wrap" | "replace";
    view: string;
    export?: string;
    props?: unknown;
    priority?: number;
  }
  export interface RegisterDockOptions {
    id: string;
    title: string;
    edge: "left" | "right" | "top" | "bottom";
    view: string;
    export?: string;
    props?: unknown;
  }
  export const command: EventStream<{ command: string }>;
  export function notify(title: string, body: string): Promise<void>;
  export function actions(): string[];
  export function bindAction(
    event: string,
    commandId: string | null,
    mode?: "observe" | "replace",
  ): Promise<boolean>;
  export function registerSlot(options: RegisterSlotOptions): Promise<unknown>;
  export function registerDock(options: RegisterDockOptions): Promise<unknown>;
  export function unregister(handle: unknown): Promise<void>;
}

declare module "ardia/shortcuts" {
  export interface EventStream<T> {
    on(handler: (event: T) => void): () => void;
  }
  export const fired: EventStream<{ command: string }>;
}

declare module "ardia/storage" {
  export function get(key: string): Promise<unknown>;
  export function set(key: string, value: unknown): Promise<void>;
  export function remove(key: string): Promise<void>;
  export function keys(): Promise<string[]>;
}

declare module "ardia/process" {
  export interface EventStream<T> {
    on(handler: (event: T) => void): () => void;
  }
  export function spawn(
    bin: string,
    args: string[],
    options?: Record<string, unknown>,
  ): Promise<{ id: number }>;
  export const output: EventStream<{
    id: number;
    stream: "stdout" | "stderr";
    data: string;
  }>;
  export const exit: EventStream<{
    id: number;
    code: number | null;
    signal: number | null;
  }>;
}

declare namespace JSX {
  interface IntrinsicAttributes {
    key?: string | number;
  }
  interface IntrinsicElements {
    div: {
      class?: string;
      onClick?: () => void;
      onMouseDown?: (event?: { x?: number; y?: number; clickCount?: number }) => void;
      onMouseMove?: (event?: { x?: number; y?: number; clickCount?: number }) => void;
      onMouseUp?: (event?: { x?: number; y?: number; clickCount?: number }) => void;
      onScroll?: (event?: { dx?: number; dy?: number; unit?: "pixels" | "lines" }) => void;
      onHover?: (hovered?: unknown) => void;
      children?: unknown;
      key?: string | number;
    };
    img: {
      src?: string;
      class?: string;
      key?: string | number;
    };
  }
}
