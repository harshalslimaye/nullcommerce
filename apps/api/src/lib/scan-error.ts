// Why a scan's background run failed, as the errorKind and errorMessage saved on the scan. Raw
// errors are never saved: they can hold model output or request details.
import { NoObjectGeneratedError, TypeValidationError } from 'ai';
import { ZodError } from 'zod';

export type ScanFailure = {
  errorKind: 'unreachable' | 'invalid_output' | 'model_failed';
  errorMessage: string;
};

// A failure whose kind is already known where it happens, e.g. a homepage that cannot be read.
export class ScanError extends Error {
  constructor(
    readonly errorKind: ScanFailure['errorKind'],
    message: string,
  ) {
    super(message);
    this.name = 'ScanError';
  }
}

export function scanFailure(error: unknown): ScanFailure {
  if (error instanceof ScanError) {
    return { errorKind: error.errorKind, errorMessage: error.message };
  }

  // A model answer that did not fit its schema, or a built profile that did not validate.
  if (
    NoObjectGeneratedError.isInstance(error) ||
    TypeValidationError.isInstance(error) ||
    error instanceof ZodError
  ) {
    return {
      errorKind: 'invalid_output',
      errorMessage: 'The store profile could not be built from the model’s answers.',
    };
  }

  // Anything else: the model call failed, timed out or gave no answer.
  return {
    errorKind: 'model_failed',
    errorMessage: 'The model could not finish reading the store.',
  };
}
