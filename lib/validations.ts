import { z } from "zod";
import { MasterType } from "@prisma/client";
import { ROLES } from "@/lib/permissions";
import { MAX_DAY_HOURS } from "@/lib/entry-date";

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

export const timesheetCreateSchema = z.object({
  date: z.string().refine((s) => !Number.isNaN(Date.parse(s)), "Invalid date"),
  clientId: z.coerce.number().int().positive(),
  activityId: z.coerce.number().int().positive(),
  taskId: z.coerce.number().int().positive(),
  description: z.string().min(1, "Description required").max(2000),
  hours: z.coerce.number().min(0).max(MAX_DAY_HOURS, `Hours cannot exceed ${MAX_DAY_HOURS} per day`),
  status: z.enum(["DRAFT", "SUBMITTED"]).default("DRAFT"),
});

export const timesheetUpdateSchema = timesheetCreateSchema.partial().extend({
  status: z.enum(["DRAFT", "SUBMITTED", "APPROVED", "REJECTED"]).optional(),
  rejectionNote: z.string().max(2000).optional().nullable(),
});

export const MASTER_TYPES = Object.values(MasterType) as [MasterType, ...MasterType[]];

export const masterSchema = z.object({
  type: z.nativeEnum(MasterType),
  code: z.string().min(1).max(191).trim().transform((s) => s.toUpperCase()),
  description: z.string().max(200).optional().nullable(),
  isActive: z.boolean().optional(),
});

export const activitySchema = z.object({
  name: z.string().min(1).max(200),
  clientId: z.coerce.number().int().positive(),
  typeId: z.coerce.number().int().positive(),
  productId: z.coerce.number().int().positive(),
  versionId: z.coerce.number().int().positive(),
  moduleId: z.coerce.number().int().positive(),
  cloudOnPremId: z.coerce.number().int().positive().optional().nullable(),
  isActive: z.boolean().optional(),
  // Season 2 scope (see lib/activity-scope.ts). Required on create; on update
  // sending contractId replaces the task subset and members.
  contractId: z.coerce.number().int().positive().optional(),
  contractTaskIds: z.array(z.coerce.number().int().positive()).max(300).optional(),
  // contractTaskId -> active flag, for "Edit Tasks".
  taskActive: z.record(z.string().regex(/^\d+$/), z.boolean()).optional(),
  members: z
    .array(
      z.object({
        userId: z.coerce.number().int().positive(),
        resourceTypeId: z.coerce.number().int().positive(),
        isActive: z.boolean().optional(),
      })
    )
    .max(500)
    .optional(),
});

// Quick member edits from the Activities accordion.
export const activityMemberSchema = z.object({
  userId: z.coerce.number().int().positive(),
  resourceTypeId: z.coerce.number().int().positive().optional(),
  isActive: z.boolean().optional(),
});

export const taskSchema = z.object({
  taskId: z.string().min(1).max(191),
  taskName: z.string().min(1).max(200),
  poRef: z.string().max(80).optional().nullable(),
  activityId: z.coerce.number().int().positive(),
  isActive: z.boolean().optional(),
});

export const userSchema = z.object({
  name: z.string().min(1).max(120),
  email: z.string().email(),
  password: z.string().min(8).optional(),
  role: z.enum(ROLES),
  employeeCode: z.string().min(1).max(20),
  isActive: z.boolean().optional(),
});

const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), "Invalid date");

// New sandbox: which real timesheets to clone. Client is required; contracts
// (any number of them), activity and task (a TASK master, i.e. the SOW task across activities)
// narrow it further. `dryRun` only counts the matches.
export const sandboxCreateSchema = z
  .object({
    sandboxLabel: z.string().trim().max(120).optional(), // required unless dryRun
    clientId: z.coerce.number().int().positive(),
    dateFrom: isoDate,
    dateTo: isoDate,
    contractIds: z.array(z.coerce.number().int().positive()).max(100).optional(),
    activityId: z.coerce.number().int().positive().optional().nullable(),
    taskMasterId: z.coerce.number().int().positive().optional().nullable(),
    dryRun: z.boolean().optional(),
  })
  .refine((v) => Date.parse(v.dateFrom) <= Date.parse(v.dateTo), {
    message: "Date from must be on or before Date to",
    path: ["dateTo"],
  });

export const sandboxEntrySchema = z.object({
  sandboxLabel: z.string().min(1),
  userId: z.coerce.number().int().positive(),
  // Derived server-side from the Activity; accepted but ignored.
  clientId: z.coerce.number().int().positive().optional(),
  activityId: z.coerce.number().int().positive(),
  taskId: z.coerce.number().int().positive(),
  date: z.string(),
  description: z.string().min(1).max(2000),
  hours: z.coerce.number().min(0).max(24),
  // Defaults to the Activity's TYPE code; managers may override in a sandbox.
  type: z.string().min(1).optional(),
  managerNote: z.string().max(2000).optional().nullable(),
});

export const misGenerateSchema = z.object({
  source: z.enum(["timesheets", "sandbox"]),
  sandboxLabel: z.string().optional(),
  dateFrom: z.string(),
  dateTo: z.string(),
  employeeIds: z.array(z.coerce.number()).optional(),
  clientIds: z.array(z.coerce.number()).optional(),
});

// Staff-only query thread on a timesheet.
export const timesheetCommentSchema = z.object({
  body: z.string().trim().min(1, "Comment is empty").max(4000),
  mentionIds: z.array(z.coerce.number().int().positive()).max(20).default([]),
});

export const timesheetQueryStatusSchema = z.object({
  status: z.enum(["OPEN", "RESOLVED"]),
});

// Approve / reject several SUBMITTED entries at once from the table.
export const timesheetBulkDecisionSchema = z
  .object({
    ids: z.array(z.coerce.number().int().positive()).min(1).max(500),
    status: z.enum(["APPROVED", "REJECTED"]),
    rejectionNote: z.string().trim().max(2000).optional().nullable(),
  })
  .refine((v) => v.status === "APPROVED" || !!v.rejectionNote, {
    message: "A reason is required to reject",
    path: ["rejectionNote"],
  });

// Contract / SOW editor payload. Rates and hours are decimal strings (or
// numbers) with up to 2 decimals; totals are never accepted — the server
// derives them via lib/contract-calc.ts.
const decimalInput = z.union([z.string().max(20), z.number()]);

export const contractSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, "SOW Code is required")
    .max(80)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._\/-]*$/, "Use letters, digits and . _ / - only (no spaces)")
    .transform((s) => s.toUpperCase()),
  description: z.string().trim().max(2000).optional().nullable(),
  clientId: z.coerce.number().int().positive(),
  currencyId: z.coerce.number().int().positive(),
  // Omitted by older callers (and the seed) = TIMELY, the original behaviour.
  type: z.enum(["TIMELY", "MILESTONE", "FIXED"]).default("TIMELY"),
  rates: z
    .array(
      z.object({
        resourceTypeId: z.coerce.number().int().positive(),
        ratePerHour: decimalInput,
        // Agreed hours for the role (blank = 0).
        hours: decimalInput.optional().nullable(),
      })
    )
    .max(50),
  tasks: z
    .array(
      z.object({
        taskMasterId: z.coerce.number().int().positive(),
        // keyed by resourceTypeId
        hours: z.record(z.string().regex(/^\d+$/), decimalInput.optional()),
        // Only kept for MILESTONE contracts.
        isMilestone: z.boolean().optional(),
      })
    )
    .max(300),
});

export const contractStatusActionSchema = z.object({
  action: z.enum(["activate", "close", "reopen"]),
});
