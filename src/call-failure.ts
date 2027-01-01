/** Why a call gave no value. Others can rely on these; the messages are for people and may change. */
export type CallFailureCode =
  /** The sprite, clone or stage to call as is gone. */
  | 'NO_TARGET'
  /** No such function, or several of this name for all sprites. */
  | 'NOT_FOUND'
  /** The function is only for another sprite. */
  | 'OUT_OF_SCOPE'
  | 'INVALID_ARGUMENTS'
  | 'INVALID_RETURN'
  | 'EXECUTION_FAILED'
  /** By the caller, by stopping the project or the script, or as the sprite or clone that ran it is gone. */
  | 'CANCELLED';

export class CallFailure extends Error {
  public constructor(public readonly code: CallFailureCode, message: string) {
    super(message);
  }
}

export type CallResult = {ok: true; value: unknown} | {ok: false; code: CallFailureCode; message: string};

export function failedResult(error: unknown): CallResult {
  return {
    ok: false,
    code: error instanceof CallFailure ? error.code : 'EXECUTION_FAILED',
    message: error instanceof Error ? error.message : String(error)
  };
}
