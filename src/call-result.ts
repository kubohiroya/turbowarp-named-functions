/**
 * Why a call has no result. `CALL_FAILED` is an error that a block of the function threw; `CANCELLED` is a call that was
 * stopped, by its signal or with its script, before the function returned or ended. It also is one whose script was
 * deleted meanwhile, unless it was compiled and returned a value. `THROWN` is an error of the block `throw`.
 */
export type CallProblem =
  | 'NO_TARGET'
  | 'NOT_FOUND'
  | 'AMBIGUOUS_NAME'
  | 'OUT_OF_SCOPE'
  | 'INVALID_ARGUMENTS'
  | 'INVALID_RETURN'
  | 'CALL_FAILED'
  | 'THROWN'
  | 'CANCELLED'
  | 'TIMEOUT';

/** What another extension gets for a call. The message is for people, and may change. */
export type CallResult =
  | {readonly ok: true; readonly value: unknown}
  | {readonly ok: false; readonly code: CallProblem; readonly message: string};

/** What a call rejects with. */
export class CallFailure extends Error {
  public override readonly name = 'CallFailure';

  public constructor(public readonly code: CallProblem, message: string, options?: ErrorOptions) {
    super(message, options);
  }
}

export async function resultOf(call: () => Promise<unknown>): Promise<CallResult> {
  try {
    return {ok: true, value: await call()};
  } catch (error) {
    return {
      ok: false, code: error instanceof CallFailure ? error.code : 'CALL_FAILED',
      message: error instanceof Error ? error.message : String(error)
    };
  }
}
