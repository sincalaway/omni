import { z } from 'zod'

/** The previous omnid on this data root died on this boot without releasing its instance lock. */
export const OmnidUnexpectedExitSchema = z.object({
  pid: z.number().int().positive(),
  version: z.string().max(255),
  /** When the exited run took the lock. */
  acquiredAt: z.iso.datetime({ offset: true })
})

export type OmnidUnexpectedExit = z.infer<typeof OmnidUnexpectedExitSchema>
