import { z } from 'zod';

export const PaymentsConfigSchema = z.object({
  enabled: z.boolean().default(true),
  tempo: z.object({
    address: z.string().optional(),
    testnet: z.boolean().default(false),
    deposit: z.string().optional(),
    maxDeposit: z.string().optional(),
  }).optional(),
  stripe: z.object({
    spt_source: z.string().optional(),
  }).optional(),
  limits: z.object({
    per_call: z.number().default(1.00),
    per_session: z.number().default(20.00),
    daily: z.number().default(100.00),
  }).default({}),
  auto_approve_under: z.number().default(0.25),
  allowed_services: z.array(z.string()).default([]),
  blocked_services: z.array(z.string()).default([]),
});

export type PaymentsConfig = z.infer<typeof PaymentsConfigSchema>;
