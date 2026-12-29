/* tslint:disable */
/* eslint-disable */

export class Room {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * The badge of whoever this key package belongs to, once checked, as JSON.
     */
    admit(key_package: string, now: number): string;
    /**
     * `show`: a JSON list of message ids.
     */
    bundle(show: string, reviewer: string, now: number): string;
    close(reason: string, keep_messages: boolean): void;
    keyPackage(): string | undefined;
    /**
     * JSON of the next thing to publish, or undefined.
     */
    next(now: number): string | undefined;
    static open(config: string, identity: Uint8Array | number[], now: number): Room;
    pair(member: string, code: string, now: number): void;
    receipt(now: number): string;
    /**
     * JSON list of what happened.
     */
    receive(seq: number, subject: string, data: string, now: number): string;
    rejoin(badge: string, now: number): void;
    relayAt(latest: number): void;
    remove(id: string, now: number): void;
    static restore(saved: Uint8Array | number[], identity: Uint8Array | number[]): Room;
    save(): Uint8Array;
    send(kind: string, body: string, now: number): string;
    takeEvents(): string;
    view(): string;
}

export function publicKey(bytes: Uint8Array | number[]): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_room_free: (a: number, b: number) => void;
    readonly publicKey: (a: number, b: number) => [number, number, number, number];
    readonly room_admit: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly room_bundle: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly room_close: (a: number, b: number, c: number, d: number) => void;
    readonly room_keyPackage: (a: number) => [number, number];
    readonly room_next: (a: number, b: number) => [number, number, number, number];
    readonly room_open: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
    readonly room_pair: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number];
    readonly room_receipt: (a: number, b: number) => [number, number, number, number];
    readonly room_receive: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number, number, number];
    readonly room_rejoin: (a: number, b: number, c: number, d: number) => [number, number];
    readonly room_relayAt: (a: number, b: number) => void;
    readonly room_remove: (a: number, b: number, c: number, d: number) => [number, number];
    readonly room_restore: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly room_save: (a: number) => [number, number, number, number];
    readonly room_send: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly room_takeEvents: (a: number) => [number, number, number, number];
    readonly room_view: (a: number) => [number, number, number, number];
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
