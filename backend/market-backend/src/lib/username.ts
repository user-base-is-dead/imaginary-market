import { z } from 'zod'

export const RESERVED = new Set(['admin', 'administrator', 'support', 'staff', 'imaginary', 'root', 'system', 'moderator', 'help'])

/** 3-20 lowercase letters, digits or underscores. Stored lowercase, so "Rahul" and "rahul" are the same handle. */
export const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,20}$/, 'Username must be 3 to 20 letters, numbers or underscores')
  .refine((v) => !RESERVED.has(v), 'That username is reserved. Pick another')
