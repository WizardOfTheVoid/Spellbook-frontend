import type { CoreCallResult } from '../types';
import { publicResultMessage } from '@spellbook/shared/publicErrors'

/**
 * Handles response bodies whose content may be JSON or plain text.
 * It also normalizes envelope error messages so IPC handlers return consistent failures.
 */
export class ResponseParser {
  static parseText(text: string): unknown {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  static getCallErrorMessage(result: CoreCallResult, fallback: string): string {
    return publicResultMessage(result, fallback)
  }
}
