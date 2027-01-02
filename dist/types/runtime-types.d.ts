/** The narrow slice of the TurboWarp VM runtime this extension depends on. */
export interface SerializedField {
    name?: string;
    value?: unknown;
}
export interface SerializedInput {
    block?: string | null;
    shadow?: string | null;
}
export interface SerializedBlock {
    id: string;
    opcode: string;
    topLevel?: boolean;
    shadow?: boolean;
    /** Id of the next block in the same stack, as the VM serializes a script. */
    next?: string | null;
    /** Id of the block above in the same stack, or else of the block that this one is inside. */
    parent?: string | null;
    inputs?: Record<string, SerializedInput>;
    fields?: Record<string, SerializedField>;
    mutation?: unknown;
}
export interface RuntimeTarget {
    id?: string;
    isOriginal?: boolean;
    isStage?: boolean;
    /** Shared by a sprite and its clones. */
    sprite?: unknown;
    getName?(): string;
    blocks: {
        _blocks: Record<string, SerializedBlock>;
        /** The VM's own caches of these blocks. `scripts` is a new object after every change of a block. */
        _cache?: {
            scripts?: object;
        };
    };
}
export interface RuntimeThread {
    topBlock?: string;
    /** The sprite, clone, or stage the thread runs as. */
    target?: RuntimeTarget;
    /** Where the running blocks are, when it is not the target: the palette has its own container. */
    blockContainer?: {
        _blocks: Record<string, SerializedBlock>;
    };
    peekStack?(): string | null | undefined;
    /** The running blocks without the compiler, outermost first. Each is inside the one before it. */
    stack?: readonly (string | null)[];
    /** The state of each block in `stack`. */
    stackFrames?: readonly {
        isLoop?: boolean;
        waitingReporter?: unknown;
        executionContext?: Record<string, unknown> | null;
    }[];
    popStack?(): unknown;
    goToNextBlock?(): void;
    /** Puts a block, or null for the end of the blocks, in the place of the innermost one. */
    reuseStackForNextBlock?(blockId: string | null): void;
    /** One of the `STATUS_*` constants of the VM's `Thread`. */
    status?: number;
    /** Whether the compiler runs the thread. The VM sets it on every thread; false means the interpreter. */
    isCompiled?: boolean;
    /** The running code of a compiled script that can wait. */
    generator?: {
        next(): unknown;
        throw?(error: unknown): unknown;
    } | null;
    /** Whether the VM already tried to compile the thread, successfully or not. */
    triedToCompile?: boolean;
    /** The VM stopped the thread before its script ended, such as when its clone was deleted. */
    isKilled?: boolean;
    /** Compiles the thread, whatever the project's compiler setting, or leaves it to the interpreter. */
    tryCompile?(): void;
}
/**
 * Version 1 of the thread execution port of the TurboWarp Plus VM (`kubohiroya/scratch-vm`).
 * Stock TurboWarp does not have it.
 */
export interface ThreadExecutionPort {
    version: number;
    /** Starts a new thread at the top of a script, even if the script is already running. */
    startScript(topBlockId: string, target: RuntimeTarget): RuntimeThread;
    /** Runs a thread inside the current block until it finishes, waits, or uses up the time limit. */
    runNow(thread: RuntimeThread, options?: {
        timeLimitMs?: number;
    }): 'done' | 'waiting' | 'yielded';
}
export interface RuntimeLike {
    targets: RuntimeTarget[];
    getTargetById?(id: string): RuntimeTarget | undefined;
    threads: RuntimeThread[];
    /** The project's compiler setting. */
    compilerOptions?: {
        enabled?: boolean;
    };
    /** Set while a debugger watches the blocks. Nothing runs while it is paused. */
    blockExecutionObserver?: {
        paused?: boolean;
    } | null;
    /** The sprite or stage shown in the editor. */
    getEditingTarget?(): RuntimeTarget | null | undefined;
    extensionManager?: {
        refreshBlocks?(extensionId: string): Promise<unknown>;
    };
    getThreadExecutionPort?(): ThreadExecutionPort;
    /** Starts a thread at any block, as the VM itself does. The thread execution port only starts whole scripts. */
    _pushThread?(blockId: string, target: RuntimeTarget): RuntimeThread;
    _stopThread?(thread: RuntimeThread): void;
    on(event: string, listener: (...args: unknown[]) => void): void;
    /** As `on`, but called before the listeners already there. */
    prependListener?(event: string, listener: (...args: unknown[]) => void): void;
    off?(event: string, listener: (...args: unknown[]) => void): void;
}
export interface BlockUtilityLike {
    thread?: RuntimeThread;
    /** State of this block that lasts while the blocks inside it run. */
    stackFrame?: Record<string, unknown>;
    startBranch?(branch: number, isLoop: boolean): void;
    /** Of the interpreter. Runs a script inside the block that the thread is at. */
    sequencer?: {
        stepToBranch(thread: RuntimeThread, branch: number, isLoop: boolean): void;
    };
}
