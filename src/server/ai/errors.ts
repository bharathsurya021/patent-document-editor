import { AiError, type AiErrorCode } from '../../editor/types';

/** Operator-facing details. Logged on the server, never sent to the browser. */
export interface ProviderErrorDetails {
  status?: number;
  requestId?: string;
}

export class ProviderError extends AiError {
  constructor(
    code: AiErrorCode,
    message: string,
    readonly details: ProviderErrorDetails = {},
  ) {
    super(code, message);
  }
}

/** End-user wording shared by all providers. */
export const messages = {
  auth: "The AI service rejected the server's credentials. Ask your administrator to check them.",
  billing: 'The AI account cannot take more requests. Ask your administrator to check its billing.',
  model: 'The configured AI model is not available. Ask your administrator to check the model setting.',
  rateLimited: 'The AI service is busy. Wait a minute and try again.',
  tooLarge: 'This request is too large for the AI model. Select less text or start a new chat.',
  cutOff: 'The response was too long and was cut off. Select less text or ask for something shorter.',
  refused: 'The AI declined this request. Try rewording it or choosing different text.',
  invalidResponse: 'The AI returned a response that could not be used. Try again.',
  badRequest: 'The AI service could not process this request. Try again with less text.',
  network: 'The server could not reach the AI service. Try again in a moment.',
  timeout: 'The AI took too long to respond. Try again with less text.',
  unavailable: 'The AI service had a problem. Try again in a moment.',
} as const;
