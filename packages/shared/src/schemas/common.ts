import { z } from 'zod';
import { normalizePhoneToE164 } from '../phone.js';

export const e164PhoneSchema = z.string().transform((value, ctx) => {
  try {
    return normalizePhoneToE164(value);
  } catch (error) {
    ctx.addIssue({
      code: 'custom',
      message: error instanceof Error ? error.message : 'Invalid phone number',
    });
    return z.NEVER;
  }
});

export const uuidSchema = z.uuid();
