import { AppError } from '../../../utils/errors';
import { B2B_BUYER_ERROR_MESSAGES, type B2bBuyerErrorCode } from './b2b-buyer';

/** 400 with a stable `error.code` (e.g. `B2B_VAT_ID_INVALID`) the web maps to its own copy. */
export class B2bBuyerError extends AppError {
  public readonly reason: B2bBuyerErrorCode;

  constructor(reason: B2bBuyerErrorCode) {
    super(B2B_BUYER_ERROR_MESSAGES[reason], 400, reason.toUpperCase(), { reason });
    this.reason = reason;
  }
}
